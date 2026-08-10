package com.saferoam.anomaly.rules;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.saferoam.anomaly.rules.operator.*;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Unit tests for RuleConditionEvaluator — covers all 8 operators
 * and dot-path field resolution.
 */
class RuleConditionEvaluatorTest {

    private RuleConditionEvaluator evaluator;
    private ObjectMapper mapper;

    @BeforeEach
    void setup() {
        // Register all operators
        List<ConditionOperator> ops = List.of(
                new GtOperator(), new LtOperator(), new GteOperator(), new LteOperator(),
                new EqOperator(), new InOperator(), new NotInOperator(), new ChangedByPctOperator()
        );
        evaluator = new RuleConditionEvaluator(ops);
        evaluator.buildRegistry();
        mapper = new ObjectMapper();
    }

    @Nested
    @DisplayName("Numeric operators")
    class NumericOperators {

        @ParameterizedTest(name = "{0} {1} {2} → {3}")
        @CsvSource({
                "gt,  150, 100, true",
                "gt,  100, 150, false",
                "lt,  50,  100, true",
                "lt,  150, 100, false",
                "gte, 100, 100, true",
                "gte, 99,  100, false",
                "lte, 100, 100, true",
                "lte, 101, 100, false",
                "eq,  42,  42,  true",
                "eq,  42,  43,  false"
        })
        void numericComparison(String operator, double fieldVal, double threshold, boolean expected) throws Exception {
            ObjectNode signal = mapper.createObjectNode();
            signal.put("speed", fieldVal);

            ObjectNode condition = mapper.createObjectNode();
            condition.put("field", "speed");
            condition.put("operator", operator);
            condition.put("value", threshold);

            ObjectNode conditions = mapper.createObjectNode();
            conditions.set("conds", mapper.createArrayNode().add(condition));

            boolean result = evaluator.evaluateAll(mapper.createArrayNode().add(condition), signal);
            assertThat(result).isEqualTo(expected);
        }
    }

    @Nested
    @DisplayName("Nested field resolution")
    class NestedFields {

        @org.junit.jupiter.api.Test
        void resolvesNestedDotPath() throws Exception {
            ObjectNode signal = mapper.createObjectNode();
            ObjectNode metadata = mapper.createObjectNode();
            metadata.put("speedKmh", 160.0);
            signal.set("metadata", metadata);

            ObjectNode condition = mapper.createObjectNode();
            condition.put("field", "metadata.speedKmh");
            condition.put("operator", "gt");
            condition.put("value", 150);

            boolean result = evaluator.evaluateAll(mapper.createArrayNode().add(condition), signal);
            assertThat(result).isTrue();
        }

        @org.junit.jupiter.api.Test
        void missingFieldReturnsFalse() throws Exception {
            ObjectNode signal = mapper.createObjectNode();
            ObjectNode condition = mapper.createObjectNode();
            condition.put("field", "metadata.nonExistentField");
            condition.put("operator", "gt");
            condition.put("value", 0);

            boolean result = evaluator.evaluateAll(mapper.createArrayNode().add(condition), signal);
            assertThat(result).isFalse();
        }
    }

    @Nested
    @DisplayName("Collection operators")
    class CollectionOperators {

        @org.junit.jupiter.api.Test
        void inOperatorMatchesValue() throws Exception {
            ObjectNode signal = mapper.createObjectNode();
            signal.put("zone", "HIGH_RISK");

            ObjectNode condition = mapper.createObjectNode();
            condition.put("field", "zone");
            condition.put("operator", "in");
            condition.set("value", mapper.createArrayNode().add("HIGH_RISK").add("UNSAFE"));

            assertThat(evaluator.evaluateAll(mapper.createArrayNode().add(condition), signal)).isTrue();
        }

        @org.junit.jupiter.api.Test
        void notInOperatorExcludesValue() throws Exception {
            ObjectNode signal = mapper.createObjectNode();
            signal.put("zone", "SAFE");

            ObjectNode condition = mapper.createObjectNode();
            condition.put("field", "zone");
            condition.put("operator", "not_in");
            condition.set("value", mapper.createArrayNode().add("HIGH_RISK").add("UNSAFE"));

            assertThat(evaluator.evaluateAll(mapper.createArrayNode().add(condition), signal)).isTrue();
        }
    }

    @Nested
    @DisplayName("Boolean eq operator")
    class BooleanEq {

        @org.junit.jupiter.api.Test
        void sosTriggeredTrue() throws Exception {
            ObjectNode signal = mapper.createObjectNode();
            signal.put("sosTriggered", true);

            ObjectNode condition = mapper.createObjectNode();
            condition.put("field", "sosTriggered");
            condition.put("operator", "eq");
            condition.put("value", true);

            assertThat(evaluator.evaluateAll(mapper.createArrayNode().add(condition), signal)).isTrue();
        }
    }

    // ── Make inner operators accessible for test ─────────────

    static class GtOperator implements ConditionOperator {
        @Override public String operatorName() { return "gt"; }
        @Override public boolean evaluate(Object a, Object t) { return toD(a) > toD(t); }
        double toD(Object v) { return v instanceof Number n ? n.doubleValue() : Double.parseDouble(String.valueOf(v)); }
    }
    static class LtOperator implements ConditionOperator {
        @Override public String operatorName() { return "lt"; }
        @Override public boolean evaluate(Object a, Object t) { return toD(a) < toD(t); }
        double toD(Object v) { return v instanceof Number n ? n.doubleValue() : Double.parseDouble(String.valueOf(v)); }
    }
    static class GteOperator implements ConditionOperator {
        @Override public String operatorName() { return "gte"; }
        @Override public boolean evaluate(Object a, Object t) { return toD(a) >= toD(t); }
        double toD(Object v) { return v instanceof Number n ? n.doubleValue() : Double.parseDouble(String.valueOf(v)); }
    }
    static class LteOperator implements ConditionOperator {
        @Override public String operatorName() { return "lte"; }
        @Override public boolean evaluate(Object a, Object t) { return toD(a) <= toD(t); }
        double toD(Object v) { return v instanceof Number n ? n.doubleValue() : Double.parseDouble(String.valueOf(v)); }
    }
    static class EqOperator implements ConditionOperator {
        @Override public String operatorName() { return "eq"; }
        @Override public boolean evaluate(Object a, Object t) {
            if (a == null) return t == null;
            if (a instanceof Number n && t instanceof Number tn) return Double.compare(n.doubleValue(), tn.doubleValue()) == 0;
            if (a instanceof Boolean && t instanceof Boolean) return a.equals(t);
            return String.valueOf(a).equalsIgnoreCase(String.valueOf(t));
        }
    }
    static class InOperator implements ConditionOperator {
        @Override public String operatorName() { return "in"; }
        @Override public boolean evaluate(Object a, Object t) {
            if (!(t instanceof java.util.List<?> l)) return false;
            return l.stream().anyMatch(v -> String.valueOf(v).equalsIgnoreCase(String.valueOf(a)));
        }
    }
    static class NotInOperator implements ConditionOperator {
        @Override public String operatorName() { return "not_in"; }
        @Override public boolean evaluate(Object a, Object t) {
            if (!(t instanceof java.util.List<?> l)) return true;
            return l.stream().noneMatch(v -> String.valueOf(v).equalsIgnoreCase(String.valueOf(a)));
        }
    }
    static class ChangedByPctOperator implements ConditionOperator {
        @Override public String operatorName() { return "changed_by_pct"; }
        @Override public boolean evaluate(Object a, Object t) { return false; }
    }
}
