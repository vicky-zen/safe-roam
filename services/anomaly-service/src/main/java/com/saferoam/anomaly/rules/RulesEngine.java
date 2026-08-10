package com.saferoam.anomaly.rules;

import com.fasterxml.jackson.databind.JsonNode;
import com.saferoam.anomaly.entity.Rule;
import com.saferoam.anomaly.enums.EntityType;
import com.saferoam.anomaly.repository.RuleRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.cache.annotation.Cacheable;
import org.springframework.stereotype.Component;

import java.util.List;

/**
 * Orchestrates evaluation of all active rules against an incoming signal.
 *
 * Rules are fetched ordered by priority ASC (lower number = higher priority).
 * Each matched rule produces a RuleMatch result consumed by the AnomalyProcessor.
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class RulesEngine {

    private final RuleRepository ruleRepository;
    private final RuleConditionEvaluator evaluator;

    /**
     * Evaluates all enabled rules against the given signal.
     *
     * @param signal      the incoming signal as a JsonNode
     * @param entityType  used to filter rules applicable to this entity type
     * @return list of rules that matched
     */
    public List<RuleMatch> evaluate(JsonNode signal, EntityType entityType) {
        List<Rule> activeRules = ruleRepository.findByEnabledTrueOrderByPriorityAsc();

        return activeRules.stream()
                .filter(rule -> appliesTo(rule, entityType))
                .filter(rule -> evaluator.evaluateAll(rule.getConditions(), signal))
                .map(rule -> new RuleMatch(rule.getId(), rule.getName(),
                        rule.getAnomalyType(), rule.getSeverity(),
                        rule.getCooldownSeconds()))
                .toList();
    }

    private boolean appliesTo(Rule rule, EntityType entityType) {
        JsonNode types = rule.getEntityTypes();
        if (types == null || types.isEmpty()) return true;
        for (JsonNode t : types) {
            if (t.asText().equalsIgnoreCase(entityType.name())) return true;
        }
        return false;
    }
}
