package com.saferoam.anomaly.repository.readmodel;

import com.saferoam.anomaly.entity.readmodel.LocationSignalReadModel;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

@Repository
public interface LocationSignalReadModelRepository extends JpaRepository<LocationSignalReadModel, UUID> {

    boolean existsByEventId(String eventId);

    List<LocationSignalReadModel> findBySessionIdAndCapturedAtGreaterThanEqualOrderByCapturedAtDesc(
            String sessionId,
            Instant since);
}
