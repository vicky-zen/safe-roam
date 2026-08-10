package com.saferoam.anomaly.enums;

import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import static org.assertj.core.api.Assertions.assertThat;

class StatusTransitionTest {

    @ParameterizedTest(name = "{0} → {1} = {2}")
    @CsvSource({
            "OPEN,         ACKNOWLEDGED,  true",
            "OPEN,         RESOLVED,      true",
            "OPEN,         FALSE_POSITIVE,true",
            "ACKNOWLEDGED, RESOLVED,      true",
            "ACKNOWLEDGED, FALSE_POSITIVE,true",
            "RESOLVED,     OPEN,          false",
            "RESOLVED,     ACKNOWLEDGED,  false",
            "FALSE_POSITIVE, OPEN,        false",
            "FALSE_POSITIVE, RESOLVED,    false",
            "ACKNOWLEDGED, OPEN,          false"
    })
    void statusMachineTransitions(Status from, Status to, boolean expected) {
        assertThat(from.canTransitionTo(to)).isEqualTo(expected);
    }
}
