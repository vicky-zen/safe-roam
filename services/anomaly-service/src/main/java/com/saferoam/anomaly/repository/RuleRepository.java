package com.saferoam.anomaly.repository;

import com.saferoam.anomaly.entity.Rule;
import com.saferoam.anomaly.enums.AnomalyType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.UUID;

@Repository
public interface RuleRepository extends JpaRepository<Rule, UUID> {

    List<Rule> findByEnabledTrueOrderByPriorityAsc();

    List<Rule> findByAnomalyTypeAndEnabledTrue(AnomalyType anomalyType);

    boolean existsByName(String name);
}
