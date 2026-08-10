package com.saferoam.anomaly.repository.readonly;

import com.saferoam.anomaly.entity.readonly.UnsafeZoneProjection;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.List;

@Repository
public interface UnsafeZoneProjectionRepository extends JpaRepository<UnsafeZoneProjection, String> {

    /**
     * Find active zones within a radius (Haversine approximation using degrees).
     * ~0.009 degrees ≈ 1 km at equator.
     */
    @Query("""
        SELECT z FROM UnsafeZoneProjection z
        WHERE z.isActive = true
          AND ABS(z.lat - :lat) < :latDelta
          AND ABS(z.lng - :lng) < :lngDelta
        """)
    List<UnsafeZoneProjection> findActiveNear(
            @Param("lat") double lat,
            @Param("lng") double lng,
            @Param("latDelta") double latDelta,
            @Param("lngDelta") double lngDelta);
}
