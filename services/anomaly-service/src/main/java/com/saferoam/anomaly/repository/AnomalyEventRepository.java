package com.saferoam.anomaly.repository;

import com.saferoam.anomaly.entity.AnomalyEvent;
import com.saferoam.anomaly.entity.AnomalyEventId;
import com.saferoam.anomaly.enums.AnomalyType;
import com.saferoam.anomaly.enums.EntityType;
import com.saferoam.anomaly.enums.Severity;
import com.saferoam.anomaly.enums.Status;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Repository
public interface AnomalyEventRepository
        extends JpaRepository<AnomalyEvent, AnomalyEventId>,
                JpaSpecificationExecutor<AnomalyEvent> {

    /**
     * Find by UUID only (without knowing detectedAt partition key).
     * Used for single-record lookups via API.
     */
    @Query("SELECT a FROM AnomalyEvent a WHERE a.id = :id")
    Optional<AnomalyEvent> findByUuid(@Param("id") UUID id);

    @Query("SELECT a FROM AnomalyEvent a WHERE a.id IN :ids")
    List<AnomalyEvent> findAllByIds(@Param("ids") List<UUID> ids);

    @Query("""
        SELECT a FROM AnomalyEvent a
        WHERE (:entityId IS NULL OR a.entityId = :entityId)
          AND (:entityType IS NULL OR a.entityType = :entityType)
          AND (:severity IS NULL OR a.severity = :severity)
          AND (:status IS NULL OR a.status = :status)
          AND (:anomalyType IS NULL OR a.anomalyType = :anomalyType)
          AND (:from IS NULL OR a.detectedAt >= :from)
          AND (:to IS NULL OR a.detectedAt <= :to)
        """)
    Page<AnomalyEvent> findWithFilters(
            @Param("entityId") String entityId,
            @Param("entityType") EntityType entityType,
            @Param("severity") Severity severity,
            @Param("status") Status status,
            @Param("anomalyType") AnomalyType anomalyType,
            @Param("from") Instant from,
            @Param("to") Instant to,
            Pageable pageable);

    // ── Stats queries ──────────────────────────────────────────

    @Query("SELECT a.severity, COUNT(a) FROM AnomalyEvent a WHERE a.detectedAt >= :since GROUP BY a.severity")
    List<Object[]> countBySeveritySince(@Param("since") Instant since);

    @Query("SELECT a.anomalyType, COUNT(a) FROM AnomalyEvent a WHERE a.detectedAt >= :since GROUP BY a.anomalyType")
    List<Object[]> countByTypeSince(@Param("since") Instant since);

    @Query("""
        SELECT COUNT(a) FROM AnomalyEvent a
        WHERE a.status IN ('RESOLVED','FALSE_POSITIVE')
          AND a.detectedAt >= :since
        """)
    long countResolved(@Param("since") Instant since);

    @Query(value = """
        SELECT AVG(EXTRACT(EPOCH FROM (resolved_at - detected_at)))
        FROM anomaly_events
        WHERE resolved_at IS NOT NULL AND detected_at >= :since
        """, nativeQuery = true)
    Double avgResolutionSeconds(@Param("since") Instant since);

    @Query("""
        SELECT a.entityId, COUNT(a) as cnt FROM AnomalyEvent a
        WHERE a.detectedAt >= :since
        GROUP BY a.entityId
        ORDER BY cnt DESC
        """)
    List<Object[]> topEntitiesBySince(@Param("since") Instant since, Pageable pageable);

    @Query("SELECT COUNT(a) FROM AnomalyEvent a WHERE a.detectedAt >= :since")
    long countSince(@Param("since") Instant since);

    // ── Bulk update ─────────────────────────────────────────────

    @Modifying
    @Query("""
        UPDATE AnomalyEvent a SET a.status = :status, a.updatedAt = :now
        WHERE a.id IN :ids AND a.status NOT IN ('RESOLVED','FALSE_POSITIVE')
        """)
    int bulkUpdateStatus(
            @Param("ids") List<UUID> ids,
            @Param("status") Status status,
            @Param("now") Instant now);
}
