package com.saferoam.anomaly.service;

import com.saferoam.anomaly.dto.request.RuleCreateRequest;
import com.saferoam.anomaly.dto.response.RuleResponse;
import com.saferoam.anomaly.entity.Rule;
import com.saferoam.anomaly.exception.RuleNotFoundException;
import com.saferoam.anomaly.mapper.RuleMapper;
import com.saferoam.anomaly.repository.RuleRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.UUID;

@Slf4j
@Service
@RequiredArgsConstructor
public class RuleService {

    private final RuleRepository ruleRepository;
    private final RuleMapper ruleMapper;

    public List<RuleResponse> listAll() {
        return ruleRepository.findAll().stream().map(ruleMapper::toResponse).toList();
    }

    @Transactional
    public RuleResponse create(RuleCreateRequest req) {
        Rule rule = ruleMapper.toEntity(req);
        return ruleMapper.toResponse(ruleRepository.save(rule));
    }

    @Transactional
    public RuleResponse update(UUID id, RuleCreateRequest req) {
        Rule rule = find(id);
        ruleMapper.updateEntity(req, rule);
        return ruleMapper.toResponse(ruleRepository.save(rule));
    }

    @Transactional
    public RuleResponse toggle(UUID id) {
        Rule rule = find(id);
        rule.setEnabled(!rule.isEnabled());
        Rule saved = ruleRepository.save(rule);
        log.info("Rule {} toggled to enabled={}", id, saved.isEnabled());
        return ruleMapper.toResponse(saved);
    }

    private Rule find(UUID id) {
        return ruleRepository.findById(id)
                .orElseThrow(() -> new RuleNotFoundException(id));
    }
}
