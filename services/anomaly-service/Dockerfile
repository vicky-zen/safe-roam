# ── Stage 1: Build ────────────────────────────────────────────
FROM eclipse-temurin:17-jdk-alpine AS builder

WORKDIR /build
COPY services/anomaly-service/pom.xml .
COPY services/anomaly-service/src ./src

# Download dependencies first (layer cache optimization)
RUN apk add --no-cache maven && \
    mvn dependency:go-offline -q

# Build the JAR (skip tests — run separately in CI)
RUN mvn package -DskipTests -q

# ── Stage 2: Runtime ──────────────────────────────────────────
FROM eclipse-temurin:17-jre-alpine AS runtime

LABEL maintainer="SafeRoam Platform Team"
LABEL service="saferoam-anomaly-service"
LABEL version="1.0.0"

# Non-root user for security
RUN addgroup -S anomaly && adduser -S anomaly -G anomaly

WORKDIR /app

COPY --from=builder /build/target/anomaly-service-*.jar app.jar

RUN chown anomaly:anomaly app.jar

USER anomaly

# JVM tuning for container environments
ENV JAVA_OPTS="-XX:+UseContainerSupport \
               -XX:MaxRAMPercentage=75.0 \
               -XX:InitialRAMPercentage=50.0 \
               -XX:+UseG1GC \
               -XX:+HeapDumpOnOutOfMemoryError \
               -Dfile.encoding=UTF-8 \
               -Djava.security.egd=file:/dev/./urandom"

EXPOSE 8081

HEALTHCHECK --interval=30s --timeout=10s --start-period=60s --retries=3 \
    CMD wget -qO- http://localhost:8081/health/readiness || exit 1

ENTRYPOINT ["sh", "-c", "java $JAVA_OPTS -jar app.jar"]
