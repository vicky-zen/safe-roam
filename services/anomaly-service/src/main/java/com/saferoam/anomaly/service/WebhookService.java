package com.saferoam.anomaly.service;

import com.saferoam.anomaly.dto.request.WebhookCreateRequest;
import com.saferoam.anomaly.dto.response.WebhookResponse;
import com.saferoam.anomaly.entity.Webhook;
import com.saferoam.anomaly.exception.WebhookNotFoundException;
import com.saferoam.anomaly.mapper.WebhookMapper;
import com.saferoam.anomaly.repository.WebhookRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.UUID;

@Service
@RequiredArgsConstructor
public class WebhookService {

    private final WebhookRepository webhookRepository;
    private final WebhookMapper webhookMapper;

    public List<WebhookResponse> listAll() {
        return webhookRepository.findAll().stream().map(webhookMapper::toResponse).toList();
    }

    @Transactional
    public WebhookResponse create(WebhookCreateRequest req) {
        Webhook webhook = webhookMapper.toEntity(req);
        return webhookMapper.toResponse(webhookRepository.save(webhook));
    }

    @Transactional
    public void delete(UUID id) {
        Webhook webhook = webhookRepository.findById(id)
                .orElseThrow(() -> new WebhookNotFoundException(id));
        webhookRepository.delete(webhook);
    }
}
