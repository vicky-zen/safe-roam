package com.saferoam.anomaly.rules.operator;

/**
 * Strategy interface for a single condition operator.
 * Each implementation handles one comparison type (gt, lt, eq, in, etc.).
 *
 * Implementations are Spring @Components auto-registered in OperatorRegistry.
 */
public interface ConditionOperator extends OperatorHelpers {

    /**
     * @return the operator token string this implementation handles (e.g., "gt")
     */
    String operatorName();

    /**
     * Evaluates the condition.
     *
     * @param actualValue   the value extracted from the signal/context
     * @param threshold     the configured threshold value from the rule condition
     * @return true if the condition is satisfied
     */
    boolean evaluate(Object actualValue, Object threshold);
}
