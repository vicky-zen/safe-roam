package com.saferoam.anomaly.repository;

import com.saferoam.anomaly.entity.RiskScoreSnapshot;
import com.saferoam.anomaly.enums.EntityType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Repository
public interface RiskScoreSnapshotRepository extends JpaRepository<RiskScoreSnapshot, UUID> {

    /** Latest snapshot for a given entity. */
    @Query("""
        SELECT r FROM RiskScoreSnapshot r
        WHERE r.entityId = :entityId AND r.entityType = :entityType
        ORDER BY r.createdAt DESC
        LIMIT 1
        """)
    Optional<RiskScoreSnapshot> findLatest(
            @Param("entityId") String entityId,
            @Param("entityType") EntityType entityType);

    /** Historical snapshots for trend analysis. */
    List<RiskScoreSnapshot> findByEntityIdAndEntityTypeOrderByCreatedAtDesc(
            String entityId, EntityType entityType);
}
