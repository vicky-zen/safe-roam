package com.saferoam.anomaly.engine.utils;

import java.util.List;

public class GeoUtils {

    private static final int EARTH_RADIUS_METERS = 6371000;

    /**
     * Calculates the great-circle distance between two points on the Earth's surface using the Haversine formula.
     * @param lat1 Latitude of point 1 in degrees
     * @param lon1 Longitude of point 1 in degrees
     * @param lat2 Latitude of point 2 in degrees
     * @param lon2 Longitude of point 2 in degrees
     * @return Distance in meters
     */
    public static double haversineDistance(double lat1, double lon1, double lat2, double lon2) {
        double dLat = Math.toRadians(lat2 - lat1);
        double dLon = Math.toRadians(lon2 - lon1);

        double a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
                   Math.cos(Math.toRadians(lat1)) * Math.cos(Math.toRadians(lat2)) *
                   Math.sin(dLon / 2) * Math.sin(dLon / 2);

        double c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

        return EARTH_RADIUS_METERS * c;
    }

    /**
     * Calculates the minimum distance from a point to a route (polyline).
     * Simplified: returns the distance to the closest point in the route.
     * For more accuracy, cross-track distance to the line segments could be used.
     * @param lat Point latitude
     * @param lon Point longitude
     * @param route List of latitude/longitude pairs representing the route
     * @return Minimum distance in meters
     */
    public static double distanceToRoute(double lat, double lon, List<double[]> route) {
        if (route == null || route.isEmpty()) {
            return Double.MAX_VALUE;
        }

        double minDistance = Double.MAX_VALUE;
        for (double[] point : route) {
            double distance = haversineDistance(lat, lon, point[0], point[1]);
            if (distance < minDistance) {
                minDistance = distance;
            }
        }
        return minDistance;
    }
}
