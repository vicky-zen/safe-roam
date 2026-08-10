package com.saferoam.anomaly.model;

public interface AnomalyModel {
    /**
     * Train the model with the given data.
     * @param data 2D array of doubles representing features for multiple samples
     */
    void train(double[][] data);

    /**
     * Predict the anomaly score for a given sample.
     * @param features array of doubles representing features for a single sample
     * @return anomaly score (higher means more anomalous)
     */
    double predict(double[] features);
    
    /**
     * Returns true if the sample is considered an anomaly.
     */
    boolean isAnomaly(double[] features);
}
