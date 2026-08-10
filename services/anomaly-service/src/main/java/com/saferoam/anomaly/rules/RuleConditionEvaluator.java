package com.saferoam.anomaly.rules;

import com.fasterxml.jackson.databind.JsonNode;
import com.saferoam.anomaly.rules.operator.ConditionOperator;
import jakarta.annotation.PostConstruct;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;

import java.util.List;
import java.util.Map;
import java.util.function.Function;
import java.util.stream.Collectors;

/**
 * Evaluates a single rule condition against a signal payload.
 *
 * Condition JSON format:
 * {
 *   "field": "metadata.speedKmh",   ← dot-path into the signal JsonNode
 *   "operator": "gt",
 *   "value": 150
 * }
 *
 * Field resolution supports nested paths using dot notation.
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class RuleConditionEvaluator {

    private final List<ConditionOperator> operators;
    private Map<String, ConditionOperator> operatorRegistry;

    @PostConstruct
    void buildRegistry() {
        operatorRegistry = operators.stream()
                .collect(Collectors.toMap(ConditionOperator::operatorName, Function.identity()));
        log.info("Rules engine: registered {} operators: {}", operatorRegistry.size(), operatorRegistry.keySet());
    }

    /**
     * Evaluates all conditions in the conditions array.
     * All conditions must pass (AND semantics).
     *
     * @param conditions  JsonNode array from the Rule
     * @param signal      the incoming signal JsonNode
     * @return true if all conditions are satisfied
     */
    public boolean evaluateAll(JsonNode conditions, JsonNode signal) {
        if (conditions == null || !conditions.isArray()) return false;
        for (JsonNode condition : conditions) {
            if (!evaluateOne(condition, signal)) {
                return false;
            }
        }
        return true;
    }

    private boolean evaluateOne(JsonNode condition, JsonNode signal) {
        String field = condition.path("field").asText();
        String operator = condition.path("operator").asText();
        JsonNode thresholdNode = condition.path("value");

        ConditionOperator op = operatorRegistry.get(operator);
        if (op == null) {
            log.warn("Unknown operator '{}' in rule condition — skipping", operator);
            return false;
        }

        Object actualValue = resolveField(signal, field);
        Object threshold = jsonNodeToObject(thresholdNode);

        try {
            return op.evaluate(actualValue, threshold);
        } catch (Exception e) {
            log.warn("Operator '{}' evaluation failed for field '{}': {}", operator, field, e.getMessage());
            return false;
        }
    }

    /**
     * Resolves a dot-path field from a JsonNode.
     * e.g., "metadata.speedKmh" resolves signal.metadata.speedKmh
     */
    private Object resolveField(JsonNode node, String path) {
        String[] parts = path.split("\\.");
        JsonNode current = node;
        for (String part : parts) {
            if (current == null || current.isMissingNode()) return null;
            current = current.path(part);
        }
        return jsonNodeToObject(current);
    }

    private Object jsonNodeToObject(JsonNode node) {
        if (node == null || node.isMissingNode() || node.isNull()) return null;
        if (node.isBoolean()) return node.booleanValue();
        if (node.isDouble() || node.isFloat()) return node.doubleValue();
        if (node.isLong()) return node.longValue();
        if (node.isInt()) return node.intValue();
        if (node.isTextual()) return node.textValue();
        if (node.isArray()) {
            List<Object> list = new java.util.ArrayList<>();
            node.forEach(e -> list.add(jsonNodeToObject(e)));
            return list;
        }
        return node.toString();
    }
}
