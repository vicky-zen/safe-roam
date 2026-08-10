package com.saferoam.anomaly.service;

import com.saferoam.anomaly.dto.request.AnomalyBulkUpdateRequest;
import com.saferoam.anomaly.dto.request.AnomalyUpdateRequest;
import com.saferoam.anomaly.dto.response.AnomalyDetailResponse;
import com.saferoam.anomaly.dto.response.AnomalyEventResponse;
import com.saferoam.anomaly.dto.response.AnomalyStatsResponse;
import com.saferoam.anomaly.entity.AnomalyEvent;
import com.saferoam.anomaly.entity.AnomalyStatusHistory;
import com.saferoam.anomaly.enums.AnomalyType;
import com.saferoam.anomaly.enums.EntityType;
import com.saferoam.anomaly.enums.Severity;
import com.saferoam.anomaly.enums.Status;
import com.saferoam.anomaly.exception.AnomalyNotFoundException;
import com.saferoam.anomaly.exception.InvalidStatusTransitionException;
import com.saferoam.anomaly.mapper.AnomalyMapper;
import com.saferoam.anomaly.queue.MessagePublisher;
import com.saferoam.anomaly.queue.model.AnomalyCreatedEvent;
import com.saferoam.anomaly.repository.AnomalyEventRepository;
import com.saferoam.anomaly.repository.AnomalyStatusHistoryRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.*;
import java.util.stream.Collectors;

@Slf4j
@Service
@RequiredArgsConstructor
public class AnomalyService {

    private final AnomalyEventRepository anomalyEventRepository;
    private final AnomalyStatusHistoryRepository statusHistoryRepository;
    private final AnomalyMapper anomalyMapper;
    private final MessagePublisher messagePublisher;

    @Value("${anomaly.kafka.topics.anomaly-status-changed:anomaly.status_changed}")
    private String statusChangedTopic;

    // ── List ──────────────────────────────────────────────────

    public Page<AnomalyEventResponse> list(
            String entityId, EntityType entityType, Severity severity,
            Status status, AnomalyType anomalyType,
            Instant from, Instant to,
            int page, int limit, String sortBy) {

        Sort sort = Sort.by(Sort.Direction.DESC, sortBy != null ? sortBy : "detectedAt");
        PageRequest pageable = PageRequest.of(page, limit, sort);

        return anomalyEventRepository
                .findWithFilters(entityId, entityType, severity, status, anomalyType, from, to, pageable)
                .map(anomalyMapper::toResponse);
    }

    // ── Detail ────────────────────────────────────────────────

    @Transactional(readOnly = true)
    public AnomalyDetailResponse getDetail(UUID id) {
        AnomalyEvent event = findByUuid(id);
        List<AnomalyStatusHistory> history = statusHistoryRepository.findByAnomalyIdOrderByCreatedAtAsc(id);
        return anomalyMapper.toDetailResponse(event, history);
    }

    // ── Update ────────────────────────────────────────────────

    @Transactional
    public AnomalyEventResponse update(UUID id, AnomalyUpdateRequest req) {
        AnomalyEvent event = findByUuid(id);

        if (!event.getStatus().canTransitionTo(req.status())) {
            throw new InvalidStatusTransitionException(event.getStatus(), req.status());
        }

        Status oldStatus = event.getStatus();
        event.setStatus(req.status());

        if (req.status() == Status.RESOLVED) {
            event.setResolvedAt(Instant.now());
        }

        AnomalyEvent saved = anomalyEventRepository.save(event);

        // Audit history
        statusHistoryRepository.save(AnomalyStatusHistory.builder()
                .anomalyId(id)
                .oldStatus(oldStatus.name())
                .newStatus(req.status().name())
                .changedBy(req.changedBy())
                .notes(req.notes())
                .build());

        // Publish event
        messagePublisher.publish(statusChangedTopic, event.getEntityId(),
                Map.of("anomalyId", id, "oldStatus", oldStatus, "newStatus", req.status()));

        return anomalyMapper.toResponse(saved);
    }

    // ── Bulk Update ───────────────────────────────────────────

    @Transactional
    public int bulkUpdate(AnomalyBulkUpdateRequest req) {
        int updated = anomalyEventRepository.bulkUpdateStatus(req.ids(), req.status(), Instant.now());

        // Audit each
        req.ids().forEach(id -> statusHistoryRepository.save(
                AnomalyStatusHistory.builder()
                        .anomalyId(id)
                        .newStatus(req.status().name())
                        .changedBy(req.changedBy())
                        .notes(req.notes())
                        .build()));

        log.info("Bulk updated {} anomalies to status={}", updated, req.status());
        return updated;
    }

    // ── Stats ─────────────────────────────────────────────────

    public AnomalyStatsResponse getStats(int periodHours) {
        Instant since = Instant.now().minus(periodHours, ChronoUnit.HOURS);

        long total = anomalyEventRepository.countSince(since);
        long resolved = anomalyEventRepository.countResolved(since);
        double resolutionRate = total == 0 ? 0.0 : (double) resolved / total;
        Double avgRes = anomalyEventRepository.avgResolutionSeconds(since);

        // By severity
        Map<String, Long> bySeverity = anomalyEventRepository.countBySeveritySince(since)
                .stream().collect(Collectors.toMap(r -> r[0].toString(), r -> (Long) r[1]));

        // By type
        Map<String, Long> byType = anomalyEventRepository.countByTypeSince(since)
                .stream().collect(Collectors.toMap(r -> r[0].toString(), r -> (Long) r[1]));

        // Top 10 entities
        List<AnomalyStatsResponse.EntityCount> topEntities = anomalyEventRepository
                .topEntitiesBySince(since, PageRequest.of(0, 10))
                .stream()
                .map(r -> new AnomalyStatsResponse.EntityCount(r[0].toString(), (Long) r[1]))
                .toList();

        return new AnomalyStatsResponse(total, bySeverity, byType,
                resolutionRate, avgRes, topEntities, List.of());
    }

    // ── Helpers ───────────────────────────────────────────────

    private AnomalyEvent findByUuid(UUID id) {
        return anomalyEventRepository.findByUuid(id)
                .orElseThrow(() -> new AnomalyNotFoundException(id));
    }
}
