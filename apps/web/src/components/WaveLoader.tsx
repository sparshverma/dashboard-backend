"use client";

import React from "react";

const BAR_COUNT = 5;

type WaveLoaderSize = "sm" | "md" | "lg";

interface WaveLoaderProps {
  size?: WaveLoaderSize;
  label?: string;
  className?: string;
}

export function WaveLoader({ size = "md", label = "Loading", className = "" }: WaveLoaderProps) {
  return (
    <span
      className={`wave-loader wave-loader--${size}${className ? ` ${className}` : ""}`}
      role="status"
      aria-label={label}
    >
      {Array.from({ length: BAR_COUNT }, (_, i) => (
        <span key={i} className="wave-loader__bar" aria-hidden="true" />
      ))}
      <span className="sr-only">{label}</span>
    </span>
  );
}
