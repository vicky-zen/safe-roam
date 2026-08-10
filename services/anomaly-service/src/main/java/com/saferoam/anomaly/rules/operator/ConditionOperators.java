package com.saferoam.anomaly.rules.operator;

import org.springframework.stereotype.Component;

import java.util.Collection;
import java.util.List;

/**
 * Numeric comparison operators — gt, lt, gte, lte, eq
 * Boolean and String equality — eq
 * Collection membership — in, not_in
 * Percentage change — changed_by_pct
 */

// ── gt ──────────────────────────────────────────────────────
@Component
class GtOperator implements ConditionOperator {
    @Override public String operatorName() { return "gt"; }
    @Override public boolean evaluate(Object actual, Object threshold) {
        return toDouble(actual) > toDouble(threshold);
    }
}

// ── lt ──────────────────────────────────────────────────────
@Component
class LtOperator implements ConditionOperator {
    @Override public String operatorName() { return "lt"; }
    @Override public boolean evaluate(Object actual, Object threshold) {
        return toDouble(actual) < toDouble(threshold);
    }
}

// ── gte ─────────────────────────────────────────────────────
@Component
class GteOperator implements ConditionOperator {
    @Override public String operatorName() { return "gte"; }
    @Override public boolean evaluate(Object actual, Object threshold) {
        return toDouble(actual) >= toDouble(threshold);
    }
}

// ── lte ─────────────────────────────────────────────────────
@Component
class LteOperator implements ConditionOperator {
    @Override public String operatorName() { return "lte"; }
    @Override public boolean evaluate(Object actual, Object threshold) {
        return toDouble(actual) <= toDouble(threshold);
    }
}

// ── eq ──────────────────────────────────────────────────────
@Component
class EqOperator implements ConditionOperator {
    @Override public String operatorName() { return "eq"; }
    @Override public boolean evaluate(Object actual, Object threshold) {
        if (actual == null) return threshold == null;
        if (actual instanceof Number n && threshold instanceof Number t) {
            return Double.compare(n.doubleValue(), t.doubleValue()) == 0;
        }
        return String.valueOf(actual).equalsIgnoreCase(String.valueOf(threshold));
    }
}

// ── in ──────────────────────────────────────────────────────
@Component
class InOperator implements ConditionOperator {
    @Override public String operatorName() { return "in"; }
    @Override public boolean evaluate(Object actual, Object threshold) {
        Collection<?> set = toCollection(threshold);
        String actualStr = String.valueOf(actual);
        return set.stream().anyMatch(v -> String.valueOf(v).equalsIgnoreCase(actualStr));
    }
}

// ── not_in ──────────────────────────────────────────────────
@Component
class NotInOperator implements ConditionOperator {
    @Override public String operatorName() { return "not_in"; }
    @Override public boolean evaluate(Object actual, Object threshold) {
        Collection<?> set = toCollection(threshold);
        String actualStr = String.valueOf(actual);
        return set.stream().noneMatch(v -> String.valueOf(v).equalsIgnoreCase(actualStr));
    }
}

// ── changed_by_pct ──────────────────────────────────────────
@Component
class ChangedByPctOperator implements ConditionOperator {
    @Override public String operatorName() { return "changed_by_pct"; }
    /**
     * Expects actual to be [previousValue, currentValue] as a List.
     * Returns true if |change| >= threshold%.
     */
    @Override public boolean evaluate(Object actual, Object threshold) {
        if (!(actual instanceof List<?> pair) || pair.size() < 2) return false;
        double prev = toDouble(pair.get(0));
        double curr = toDouble(pair.get(1));
        if (prev == 0) return curr != 0;
        double changePct = Math.abs((curr - prev) / prev) * 100.0;
        return changePct >= toDouble(threshold);
    }
}

// ── shared helpers (package-private) ────────────────────────
abstract class OperatorBase {
    static double toDouble(Object v) {
        if (v == null) return 0.0;
        if (v instanceof Number n) return n.doubleValue();
        if (v instanceof Boolean b) return b ? 1.0 : 0.0;
        try { return Double.parseDouble(String.valueOf(v)); } catch (Exception e) { return 0.0; }
    }
    static Collection<?> toCollection(Object v) {
        if (v instanceof Collection<?> c) return c;
        if (v instanceof Object[] arr) return List.of(arr);
        return List.of(v);
    }
}

// Static helpers — operators extend base for helper access
interface OperatorHelpers {
    default double toDouble(Object v) { return OperatorBase.toDouble(v); }
    default Collection<?> toCollection(Object v) { return OperatorBase.toCollection(v); }
}
