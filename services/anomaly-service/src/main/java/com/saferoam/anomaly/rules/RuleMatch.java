package com.saferoam.anomaly.rules;

import com.saferoam.anomaly.enums.AnomalyType;
import com.saferoam.anomaly.enums.Severity;

import java.util.UUID;

/**
 * Value object representing a matched rule result from the RulesEngine.
 */
public record RuleMatch(
        UUID ruleId,
        String ruleName,
        AnomalyType anomalyType,
        Severity severity,
        int cooldownSeconds
) {}
