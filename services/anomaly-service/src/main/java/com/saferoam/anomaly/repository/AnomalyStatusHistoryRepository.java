package com.saferoam.anomaly.repository;

import com.saferoam.anomaly.entity.AnomalyStatusHistory;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.UUID;

@Repository
public interface AnomalyStatusHistoryRepository extends JpaRepository<AnomalyStatusHistory, UUID> {
    List<AnomalyStatusHistory> findByAnomalyIdOrderByCreatedAtAsc(UUID anomalyId);
}
