package com.saferoam.anomaly.repository.readonly;

import com.saferoam.anomaly.entity.readonly.LocationPingProjection;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.time.Instant;
import java.util.List;

@Repository
public interface LocationPingProjectionRepository extends JpaRepository<LocationPingProjection, Long> {

    @Query("""
        SELECT p FROM LocationPingProjection p
        WHERE p.sessionId = :sessionId
          AND p.pingedAt >= :since
        ORDER BY p.pingedAt DESC
        """)
    List<LocationPingProjection> findRecentBySession(
            @Param("sessionId") String sessionId,
            @Param("since") Instant since);
}
