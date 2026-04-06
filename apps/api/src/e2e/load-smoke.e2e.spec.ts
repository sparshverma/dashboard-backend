import * as request from "supertest";

const LIVE_URL = process.env.API_URL || "https://api.jollyfield-1a95ff5f.centralindia.azurecontainerapps.io";

jest.setTimeout(120000);

describe("API load smoke (Live Environment)", () => {
  it("handles repeated /health requests within latency target concurrently", async () => {
    // Phase 2: Live Performance Benchmarking - Concurrent Attack
    const REQUEST_COUNT = 100;
    const start = performance.now();
    
    // Blast the health endpoint concurrently
    const requests = Array.from({ length: REQUEST_COUNT }).map(() =>
      request(LIVE_URL).get("/api/health").expect(200)
    );

    await Promise.all(requests);
    
    const totalTime = performance.now() - start;
    const averageLatency = totalTime / REQUEST_COUNT;
    
    // Target average concurrency latency
    expect(averageLatency).toBeLessThan(350);
  });
});
