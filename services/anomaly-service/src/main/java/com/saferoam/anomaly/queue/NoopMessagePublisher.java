package com.saferoam.anomaly.queue;

import org.springframework.boot.autoconfigure.condition.ConditionalOnMissingBean;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

@Configuration
public class NoopMessagePublisher {
    @Bean
    @ConditionalOnMissingBean(MessagePublisher.class)
    MessagePublisher disabledKafkaPublisher() {
        return (topic, key, payload) -> { };
    }
}
