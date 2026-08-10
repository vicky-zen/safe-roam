package com.saferoam.anomaly.model;

import smile.anomaly.LOF;

public class LofModel implements AnomalyModel {

    private LOF model;
    private int k = 20;

    public LofModel() {}

    public LofModel(int k) {
        this.k = k;
    }

    @Override
    public void train(double[][] data) {
        this.model = LOF.fit(data, k);
    }

    @Override
    public double predict(double[] features) {
        if (model == null) {
            throw new IllegalStateException("Model is not trained yet.");
        }
        return model.score(features);
    }

    @Override
    public boolean isAnomaly(double[] features) {
        if (model == null) {
            throw new IllegalStateException("Model is not trained yet.");
        }
        return model.predict(features) == 1;
    }
}
