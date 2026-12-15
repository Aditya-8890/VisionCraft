import json
from pathlib import Path
import numpy as np
import pandas as pd
from sklearn.ensemble import IsolationForest, RandomForestClassifier
from sklearn.preprocessing import LabelEncoder, MinMaxScaler

BASE_DIR = Path(r"f:\Projects\Anomaly detection for AWS")
CSV_PATH = BASE_DIR / "Indian_Climate_Dataset_2024_2025.csv"
OUT_PATH = BASE_DIR / "dashboard" / "data.js"


def main():
    df = pd.read_csv(CSV_PATH)
    df = df.drop_duplicates().copy()
    df["Date_dt"] = pd.to_datetime(df["Date"])
    df = df.sort_values("Date_dt").reset_index(drop=True)

    df["Month"] = df["Date_dt"].dt.month
    df["Day"] = df["Date_dt"].dt.day
    df["DayOfWeek"] = df["Date_dt"].dt.dayofweek

    cat_cols = ["City", "State", "AQI_Category"]
    encoders = {}
    for col in cat_cols:
        le = LabelEncoder()
        df[f"{col}_enc"] = le.fit_transform(df[col].astype(str))
        encoders[col] = le

    num_cols = [
        "Temperature_Max (°C)",
        "Temperature_Min (°C)",
        "Temperature_Avg (°C)",
        "Humidity (%)",
        "Rainfall (mm)",
        "Wind_Speed (km/h)",
        "AQI",
        "Pressure (hPa)",
        "Cloud_Cover (%)",
    ]
    feature_cols = num_cols + ["Month", "Day", "DayOfWeek", "City_enc", "State_enc", "AQI_Category_enc"]

    split_idx = int(len(df) * 0.8)
    scaler = MinMaxScaler()
    X_train = scaler.fit_transform(df.iloc[:split_idx][feature_cols])
    X_all = scaler.transform(df[feature_cols])

    iso = IsolationForest(n_estimators=200, contamination="auto", random_state=42, n_jobs=-1)
    iso.fit(X_train)
    iso_pred = iso.predict(X_all)  # -1 anomaly, 1 normal
    pseudo_labels = (iso_pred == -1).astype(int)

    rf = RandomForestClassifier(
        n_estimators=200, class_weight="balanced", random_state=42, n_jobs=-1
    )
    rf.fit(X_train, pseudo_labels[:split_idx])
    rf_probs = rf.predict_proba(X_all)[:, 1]

    # 10-step chronological window deviation proxy (scaled MSE vs rolling 10-step mean)
    X_num_scaled = scaler.transform(df[feature_cols])[:, : len(num_cols)]
    rolling_mean = pd.DataFrame(X_num_scaled).rolling(window=10, min_periods=1).mean().values
    seq_mse = np.mean((X_num_scaled - rolling_mean) ** 2, axis=1)
    train_mse = seq_mse[:split_idx]
    lstm_threshold = float(np.mean(train_mse) + 3.0 * np.std(train_mse))
    norm_lstm_err = np.clip(seq_mse / (lstm_threshold * 1.5), 0.0, 1.0)

    fusion_score = 0.5 * norm_lstm_err + 0.5 * rf_probs
    is_anomalous = ((seq_mse > lstm_threshold) | (rf_probs >= 0.5)).astype(int)

    df["rf_prob"] = np.round(rf_probs, 4)
    df["lstm_mse"] = np.round(seq_mse, 5)
    df["norm_lstm"] = np.round(norm_lstm_err, 4)
    df["fusion_score"] = np.round(fusion_score, 4)
    df["is_anomalous"] = is_anomalous
    df["iso_anomaly"] = pseudo_labels

    # Feature importance
    fi_list = [
        {"feature": col, "importance": round(float(imp), 4)}
        for col, imp in zip(feature_cols, rf.feature_importances_)
    ]
    fi_list.sort(key=lambda x: x["importance"], reverse=True)

    # Feature stats for live simulator
    feature_stats = {}
    for col in num_cols:
        feature_stats[col] = {
            "min": round(float(df[col].min()), 2),
            "max": round(float(df[col].max()), 2),
            "mean": round(float(df[col].mean()), 2),
            "std": round(float(df[col].std()), 2),
        }

    # City -> State mapping & City summaries
    city_state = (
        df[["City", "State"]].drop_duplicates().set_index("City")["State"].to_dict()
    )

    city_summaries = []
    for city, grp in df.groupby("City"):
        city_summaries.append(
            {
                "city": city,
                "state": city_state[city],
                "records": int(len(grp)),
                "temp_avg": round(float(grp["Temperature_Avg (°C)"].mean()), 2),
                "temp_max": round(float(grp["Temperature_Max (°C)"].max()), 1),
                "temp_min": round(float(grp["Temperature_Min (°C)"].min()), 1),
                "humidity": round(float(grp["Humidity (%)"].mean()), 1),
                "rainfall": round(float(grp["Rainfall (mm)"].mean()), 2),
                "wind_speed": round(float(grp["Wind_Speed (km/h)"].mean()), 2),
                "aqi": round(float(grp["AQI"].mean()), 1),
                "pressure": round(float(grp["Pressure (hPa)"].mean()), 1),
                "cloud_cover": round(float(grp["Cloud_Cover (%)"].mean()), 1),
                "anomalies": int(grp["is_anomalous"].sum()),
                "anomaly_rate": round(float(grp["is_anomalous"].mean() * 100), 2),
                "avg_fusion": round(float(grp["fusion_score"].mean()), 4),
            }
        )
    city_summaries.sort(key=lambda x: x["anomaly_rate"], reverse=True)

    # Monthly series (All + per city)
    df["YearMonth"] = df["Date_dt"].dt.strftime("%Y-%m")
    monthly_all = []
    for ym, grp in df.groupby("YearMonth"):
        monthly_all.append(
            {
                "month": ym,
                "temp_avg": round(float(grp["Temperature_Avg (°C)"].mean()), 2),
                "temp_max": round(float(grp["Temperature_Max (°C)"].mean()), 2),
                "temp_min": round(float(grp["Temperature_Min (°C)"].mean()), 2),
                "humidity": round(float(grp["Humidity (%)"].mean()), 1),
                "rainfall": round(float(grp["Rainfall (mm)"].mean()), 2),
                "wind_speed": round(float(grp["Wind_Speed (km/h)"].mean()), 2),
                "aqi": round(float(grp["AQI"].mean()), 1),
                "pressure": round(float(grp["Pressure (hPa)"].mean()), 1),
                "cloud_cover": round(float(grp["Cloud_Cover (%)"].mean()), 1),
                "anomalies": int(grp["is_anomalous"].sum()),
                "avg_fusion": round(float(grp["fusion_score"].mean()), 4),
            }
        )

    monthly_by_city = {}
    for city, cgrp in df.groupby("City"):
        rows = []
        for ym, grp in cgrp.groupby("YearMonth"):
            rows.append(
                {
                    "month": ym,
                    "temp_avg": round(float(grp["Temperature_Avg (°C)"].mean()), 2),
                    "humidity": round(float(grp["Humidity (%)"].mean()), 1),
                    "rainfall": round(float(grp["Rainfall (mm)"].mean()), 2),
                    "aqi": round(float(grp["AQI"].mean()), 1),
                    "pressure": round(float(grp["Pressure (hPa)"].mean()), 1),
                    "anomalies": int(grp["is_anomalous"].sum()),
                    "avg_fusion": round(float(grp["fusion_score"].mean()), 4),
                }
            )
        monthly_by_city[city] = rows

    # Top anomalies for inspection table
    top_anom = df.sort_values("fusion_score", ascending=False).head(60)
    anomalies_list = []
    for _, r in top_anom.iterrows():
        anomalies_list.append(
            {
                "date": r["Date"],
                "city": r["City"],
                "state": r["State"],
                "temp_max": float(r["Temperature_Max (°C)"]),
                "temp_min": float(r["Temperature_Min (°C)"]),
                "temp_avg": float(r["Temperature_Avg (°C)"]),
                "humidity": float(r["Humidity (%)"]),
                "rainfall": float(r["Rainfall (mm)"]),
                "wind_speed": float(r["Wind_Speed (km/h)"]),
                "aqi": int(r["AQI"]),
                "aqi_cat": r["AQI_Category"],
                "pressure": float(r["Pressure (hPa)"]),
                "cloud_cover": float(r["Cloud_Cover (%)"]),
                "rf_prob": float(r["rf_prob"]),
                "lstm_mse": float(r["lstm_mse"]),
                "fusion_score": float(r["fusion_score"]),
                "status": "ANOMALOUS" if r["is_anomalous"] == 1 else "NORMAL",
            }
        )

    # AQI category distribution
    aqi_dist = [
        {"category": k, "count": int(v)}
        for k, v in df["AQI_Category"].value_counts().items()
    ]

    payload = {
        "meta": {
            "total_records": int(len(df)),
            "total_columns": 13,
            "missing_values": int(df.isna().sum().sum()),
            "date_start": str(df["Date"].min()),
            "date_end": str(df["Date"].max()),
            "train_records": split_idx,
            "test_records": int(len(df) - split_idx),
            "cities": sorted(df["City"].unique().tolist()),
            "states": sorted(df["State"].unique().tolist()),
            "aqi_categories": sorted(df["AQI_Category"].unique().tolist()),
            "city_state_map": city_state,
            "lstm_threshold": round(lstm_threshold, 5),
            "total_anomalies": int(df["is_anomalous"].sum()),
            "anomaly_rate_pct": round(float(df["is_anomalous"].mean() * 100), 2),
            "iso_anomalies": int(df["iso_anomaly"].sum()),
        },
        "feature_importance": fi_list,
        "feature_stats": feature_stats,
        "city_summaries": city_summaries,
        "monthly_all": monthly_all,
        "monthly_by_city": monthly_by_city,
        "top_anomalies": anomalies_list,
        "aqi_distribution": aqi_dist,
    }

    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUT_PATH.write_text(
        "window.VISIONCRAFT_DATA = " + json.dumps(payload, indent=2) + ";\n",
        encoding="utf-8",
    )
    print(f"Successfully wrote {OUT_PATH} ({OUT_PATH.stat().st_size} bytes)")
    print(
        f"Total anomalies: {payload['meta']['total_anomalies']} "
        f"({payload['meta']['anomaly_rate_pct']}%), "
        f"LSTM threshold: {payload['meta']['lstm_threshold']}"
    )


if __name__ == "__main__":
    main()
