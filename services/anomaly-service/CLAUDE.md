# SafeRoam Anomaly Engine — CLAUDE.md

Java Spring Boot microservice for real-time anomaly detection, risk scoring, and webhook delivery.

---

## Tech Stack

*   **Java 17**
*   **Spring Boot 3.3.5**
*   **Maven** (`pom.xml` and `./mvnw` wrapper)
*   **PostgreSQL 16+** (Flyway migrations, Spring Data JPA/Hibernate)
*   **Redis** (caching, rate limiting, and websocket session handling)
*   **Apache Kafka** (real-time event streaming and ingestion)
*   **OpenTelemetry** + **Prometheus** (observability and Actuator metrics)

---

## Developer Commands

```bash
# Run application locally
./mvnw spring-boot:run

# Clean and build binary
./mvnw clean package

# Run all unit tests
./mvnw test

# Run code coverage check (JaCoCo)
./mvnw jacoco:report
```

---

## Directory Conventions

```
src/main/java/com/saferoam/anomaly/
├── config/        # Spring configuration files (Kafka, Redis, Security)
├── controller/    # Spring REST controllers
├── service/       # Business logic implementations
├── repository/    # Spring Data JPA repositories
├── entity/        # Database entities (Hibernate)
├── dto/           # Data Transfer Objects
├── mapper/        # MapStruct converters
├── queue/         # Kafka listeners and producers
├── scoring/       # Risk scoring logic and rules
└── webhook/       # Webhook dispatcher service
```

---

## Core Rules

1.  **Flyway Migrations:** Never rely on Spring Data `ddl-auto` for database updates in production. All schema changes must be declared inside `src/main/resources/db/migration/` using SQL Flyway script conventions.
2.  **DTO Validation:** REST controllers must validate request payloads using JSR-380 validation annotations (e.g., `@NotNull`, `@Size`, `@Valid`) on DTO fields.
3.  **Strict HMAC Verification:** Internal machine-to-machine requests arriving from the Express gateway must be signed with HMAC-SHA256 and verified using filters/interceptors in `security/`.
4.  **Kafka Consumer Resilience:** Log Kafka consumption failures and utilize DLQ (Dead Letter Queue) processing policies to prevent thread-blocking errors.