package com.saferoam.anomaly.repository.readmodel;

import com.saferoam.anomaly.entity.readmodel.ZoneReadModel;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

@Repository
public interface ZoneReadModelRepository extends JpaRepository<ZoneReadModel, String> {
}
