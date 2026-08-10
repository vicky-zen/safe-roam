package com.saferoam.anomaly.model;

import smile.anomaly.IsolationForest;

public class IsolationForestModel implements AnomalyModel {

    private IsolationForest model;
    
    // Default hyperparameters
    private int numTrees = 100;
    private int subSampleSize = 256;
    private double contamination = 0.1;

    public IsolationForestModel() {}

    public IsolationForestModel(int numTrees, int subSampleSize, double contamination) {
        this.numTrees = numTrees;
        this.subSampleSize = subSampleSize;
        this.contamination = contamination;
    }

    @Override
    public void train(double[][] data) {
        this.model = IsolationForest.fit(data, numTrees, subSampleSize, contamination);
    }

    @Override
    public double predict(double[] features) {
        if (model == null) {
            throw new IllegalStateException("Model is not trained yet.");
        }
        // Returns anomaly score. Note: Smile returns scores where higher is more anomalous.
        return model.score(features);
    }

    @Override
    public boolean isAnomaly(double[] features) {
        if (model == null) {
            throw new IllegalStateException("Model is not trained yet.");
        }
        // If predicted label is 1, it's an anomaly. If 0, it's normal.
        return model.predict(features) == 1;
    }
}
