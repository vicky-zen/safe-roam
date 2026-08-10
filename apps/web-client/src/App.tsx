import { useState, useEffect, useRef } from 'react';
interface TelemetryPoint {
  coords: [number, number];
  bearing: number;
  speedKmh: number;
  accuracyMeters: number;
  altitude: number;
  streetName: string;
  satellites: number;
  batteryLevel: number;
  accelerometer: [number, number, number];
  gyroscope: [number, number, number];
  ambientDb: number;
}

// Simulated GPS path coordinates in Koramangala, Bengaluru
const SIMULATED_ROUTES = {
  nightWalk: {
    name: "Midnight Commute (Solo Walk)",
    duration: "15 min walking corridor",
    path: [
      {
        coords: [12.9340, 77.6150] as [number, number],
        bearing: 45,
        speedKmh: 4.1,
        accuracyMeters: 4.5,
        altitude: 920,
        streetName: "1st Cross Rd, Koramangala 4th Block",
        satellites: 14,
        batteryLevel: 84,
        accelerometer: [0.12, 1.05, 9.81] as [number, number, number],
        gyroscope: [0.01, -0.02, 0.05] as [number, number, number],
        ambientDb: 42,
      },
      {
        coords: [12.9348, 77.6162] as [number, number],
        bearing: 52,
        speedKmh: 4.3,
        accuracyMeters: 5.2,
        altitude: 921,
        streetName: "80 Feet Rd, Koramangala",
        satellites: 12,
        batteryLevel: 83,
        accelerometer: [0.24, 1.45, 10.12] as [number, number, number],
        gyroscope: [-0.03, 0.05, -0.08] as [number, number, number],
        ambientDb: 55,
      },
      {
        coords: [12.9355, 77.6178] as [number, number],
        bearing: 60,
        speedKmh: 0.2,
        accuracyMeters: 18.5,
        altitude: 920,
        streetName: "16th Main Rd, Koramangala",
        satellites: 8,
        batteryLevel: 82,
        accelerometer: [0.01, 0.02, 9.80] as [number, number, number],
        gyroscope: [0.00, 0.00, 0.01] as [number, number, number],
        ambientDb: 38,
      },
      {
        coords: [12.9365, 77.6190] as [number, number],
        bearing: 60,
        speedKmh: 0.0,
        accuracyMeters: 22.0,
        altitude: 920,
        streetName: "16th Main Rd, Koramangala",
        satellites: 7,
        batteryLevel: 81,
        accelerometer: [0.02, -0.01, 9.81] as [number, number, number],
        gyroscope: [0.00, 0.01, 0.00] as [number, number, number],
        ambientDb: 39,
      },
      {
        coords: [12.9372, 77.6205] as [number, number],
        bearing: 62,
        speedKmh: 3.8,
        accuracyMeters: 4.8,
        altitude: 922,
        streetName: "3rd Cross Rd, Koramangala 3rd Block",
        satellites: 13,
        batteryLevel: 80,
        accelerometer: [0.18, 1.12, 9.78] as [number, number, number],
        gyroscope: [0.02, -0.04, 0.06] as [number, number, number],
        ambientDb: 46,
      },
    ] as TelemetryPoint[],
    expectedPath: [
      [12.9340, 77.6150] as [number, number],
      [12.9348, 77.6162] as [number, number],
      [12.9355, 77.6178] as [number, number],
      [12.9365, 77.6190] as [number, number],
      [12.9372, 77.6205] as [number, number],
    ],
    anomalousIndex: 2,
    telemetryLogs: [
      "Journey initialized. Polling interval: 10s. Base accuracy: 3m.",
      "Speed verified: 4.2 km/h. Heartbeat pulse received (Status: Safe).",
      "[ALERT]: Position stagnant for 180s inside unlit zone. Triggering Check-in.",
      "[ESCALATION L1]: No prompt reply. Dispatching SMS with telemetry package to circles.",
      "[RESOLVED]: Duress PIN marked safe. Active session closed by user authentication."
    ]
  },
  cabRide: {
    name: "Late-Night Ride (Cab Deviation)",
    duration: "20 min transit corridor",
    path: [
      {
        coords: [12.9340, 77.6150] as [number, number],
        bearing: 225,
        speedKmh: 38.5,
        accuracyMeters: 3.5,
        altitude: 920,
        streetName: "80 Feet Rd, Koramangala",
        satellites: 16,
        batteryLevel: 92,
        accelerometer: [0.55, 0.82, 9.95] as [number, number, number],
        gyroscope: [0.05, -0.08, 0.12] as [number, number, number],
        ambientDb: 68,
      },
      {
        coords: [12.9325, 77.6135] as [number, number],
        bearing: 228,
        speedKmh: 42.0,
        accuracyMeters: 3.8,
        altitude: 921,
        streetName: "Sarjapur Main Rd",
        satellites: 15,
        batteryLevel: 91,
        accelerometer: [0.42, 0.90, 9.82] as [number, number, number],
        gyroscope: [-0.02, 0.04, -0.06] as [number, number, number],
        ambientDb: 70,
      },
      {
        coords: [12.9302, 77.6110] as [number, number],
        bearing: 224,
        speedKmh: 45.2,
        accuracyMeters: 4.1,
        altitude: 919,
        streetName: "Sarjapur Main Rd",
        satellites: 14,
        batteryLevel: 90,
        accelerometer: [0.61, 0.78, 10.02] as [number, number, number],
        gyroscope: [0.08, -0.05, 0.11] as [number, number, number],
        ambientDb: 69,
      },
      {
        coords: [12.9268, 77.6075] as [number, number],
        bearing: 180,
        speedKmh: 24.8,
        accuracyMeters: 12.4,
        altitude: 918,
        streetName: "Unmapped Gravel Alley (Off-Route)",
        satellites: 10,
        batteryLevel: 89,
        accelerometer: [-1.22, 1.85, 11.20] as [number, number, number],
        gyroscope: [0.45, -0.62, 0.88] as [number, number, number],
        ambientDb: 72,
      },
      {
        coords: [12.9250, 77.6040] as [number, number],
        bearing: 182,
        speedKmh: 12.5,
        accuracyMeters: 19.8,
        altitude: 917,
        streetName: "Abandoned Warehouses Perimeter",
        satellites: 7,
        batteryLevel: 88,
        accelerometer: [-0.10, 0.35, 9.75] as [number, number, number],
        gyroscope: [0.08, -0.12, 0.15] as [number, number, number],
        ambientDb: 84,
      },
    ] as TelemetryPoint[],
    expectedPath: [
      [12.9340, 77.6150] as [number, number],
      [12.9325, 77.6135] as [number, number],
      [12.9302, 77.6110] as [number, number],
      [12.9282, 77.6090] as [number, number],
      [12.9265, 77.6070] as [number, number],
    ],
    anomalousIndex: 3,
    telemetryLogs: [
      "Transit journey started. GPS vector matched with Uber route map.",
      "Vehicular speed logged: 42 km/h. Encryption keys generated.",
      "Transit Corridor verified. 0.02% route variance reported.",
      "[ANOMALY]: Off-route deviation detected. Cab diverted to unmapped alleyway.",
      "[ESCALATION L2]: Initializing Silent Decoy Audio. Microphone audio stream starting.",
      "[ESCALATION L3]: Dynamic GPS coordinates and live audio stream routed to Emergency Contacts."
    ]
  }
};

// Detailed city structures for the Canvas simulator
const CITY_ROADS = [
  {
    name: "80 Feet Rd",
    path: [
      [12.9302, 77.6110],
      [12.9325, 77.6135],
      [12.9340, 77.6150],
      [12.9348, 77.6162]
    ] as [number, number][],
    width: 9,
    dashed: true
  },
  {
    name: "16th Main Rd",
    path: [
      [12.9348, 77.6162],
      [12.9355, 77.6178],
      [12.9365, 77.6190],
      [12.9372, 77.6205],
      [12.9300, 77.6190],
      [12.9260, 77.6190]
    ] as [number, number][],
    width: 7,
    dashed: false
  },
  {
    name: "Sarjapur Main Rd",
    path: [
      [12.9325, 77.6135],
      [12.9302, 77.6110],
      [12.9282, 77.6090],
      [12.9265, 77.6070]
    ] as [number, number][],
    width: 9,
    dashed: true
  },
  {
    name: "1st Cross Rd",
    path: [
      [12.9340, 77.6150],
      [12.9360, 77.6150],
      [12.9370, 77.6150]
    ] as [number, number][],
    width: 5,
    dashed: false
  },
  {
    name: "3rd Cross Rd",
    path: [
      [12.9372, 77.6205],
      [12.9355, 77.6178],
      [12.9350, 77.6150]
    ] as [number, number][],
    width: 5,
    dashed: false
  },
  {
    name: "Gravel Alley",
    path: [
      [12.9302, 77.6110],
      [12.9268, 77.6075],
      [12.9250, 77.6040]
    ] as [number, number][],
    width: 4,
    dashed: false
  }
];

const CITY_RIVER = [
  [12.9230, 77.6225] as [number, number],
  [12.9260, 77.6212] as [number, number],
  [12.9290, 77.6218] as [number, number],
  [12.9320, 77.6208] as [number, number],
  [12.9350, 77.6220] as [number, number],
  [12.9390, 77.6205] as [number, number]
];

const distanceToSegment = (pt: [number, number], p1: [number, number], p2: [number, number]): number => {
  const x = pt[1];
  const y = pt[0];
  const x1 = p1[1];
  const y1 = p1[0];
  const x2 = p2[1];
  const y2 = p2[0];
  
  const A = x - x1;
  const B = y - y1;
  const C = x2 - x1;
  const D = y2 - y1;
  
  const dot = A * C + B * D;
  const lenSq = C * C + D * D;
  let param = -1;
  if (lenSq !== 0) param = dot / lenSq;
  
  let xx, yy;
  if (param < 0) {
    xx = x1;
    yy = y1;
  } else if (param > 1) {
    xx = x2;
    yy = y2;
  } else {
    xx = x1 + param * C;
    yy = y1 + param * D;
  }
  
  const dx = x - xx;
  const dy = y - yy;
  return Math.sqrt(dx * dx + dy * dy);
};

const generateProceduralBuildings = () => {
  const list: { coords: [number, number]; w: number; l: number; h: number; type: 'standard' | 'tiered' | 'tower'; name?: string }[] = [];
  
  const minLat = 12.9230;
  const maxLat = 12.9385;
  const minLng = 77.6010;
  const maxLng = 77.6215;
  
  const latStep = 0.0012;
  const lngStep = 0.0012;
  
  const parkCenter: [number, number] = [12.9320, 77.6160];
  const parkRadius = 0.0023;
  
  // Koramangala BDA Complex Landmark Center (shifted slightly north-east to clear the road path)
  const bdaCenter: [number, number] = [12.9356, 77.6165];
  const bdaRadius = 0.0011;
  
  // Safe clearance distances in degrees
  const roadClearance = 0.00085;
  const riverClearance = 0.0012;
  
  // Collect all path lines (roads + user simulated routes) to prevent buildings from crossing any paths
  const allPathVectors: [number, number][][] = [];
  CITY_ROADS.forEach(road => allPathVectors.push(road.path));
  Object.values(SIMULATED_ROUTES).forEach(route => {
    if (route.path) allPathVectors.push(route.path.map(pt => pt.coords));
    if (route.expectedPath) allPathVectors.push(route.expectedPath);
  });
  
  for (let lat = minLat; lat <= maxLat; lat += latStep) {
    for (let lng = minLng; lng <= maxLng; lng += lngStep) {
      // Seed a pseudo-random generator based on lat/lng to get deterministic buildings
      const seed = Math.sin(lat * 12345 + lng * 67890);
      const rand = (seed - Math.floor(seed)); // range 0..1
      
      // Calculate jitter FIRST to check collision of actual final building position
      const jitterLat = (rand * 0.0002) - 0.0001;
      const jitterLng = (rand * 17 % 1 * 0.0002) - 0.0001;
      const candidate: [number, number] = [lat + jitterLat, lng + jitterLng];
      
      // 1. Check BDA Complex proximity
      const bdaDist = Math.sqrt(Math.pow(candidate[0] - bdaCenter[0], 2) + Math.pow(candidate[1] - bdaCenter[1], 2));
      if (bdaDist < bdaRadius) continue;

      // 2. Check park collision
      const parkDist = Math.sqrt(Math.pow(candidate[0] - parkCenter[0], 2) + Math.pow(candidate[1] - parkCenter[1], 2));
      if (parkDist < parkRadius) continue;
      
      // 3. Check roads and active paths collision using the jittered coordinate
      let collidesWithRoad = false;
      for (const path of allPathVectors) {
        for (let i = 0; i < path.length - 1; i++) {
          const dist = distanceToSegment(candidate, path[i], path[i + 1]);
          if (dist < roadClearance) {
            collidesWithRoad = true;
            break;
          }
        }
        if (collidesWithRoad) break;
      }
      if (collidesWithRoad) continue;
      
      // 4. Check river collision
      let collidesWithRiver = false;
      for (let i = 0; i < CITY_RIVER.length - 1; i++) {
        const dist = distanceToSegment(candidate, CITY_RIVER[i], CITY_RIVER[i + 1]);
        if (dist < riverClearance) {
          collidesWithRiver = true;
          break;
        }
      }
      if (collidesWithRiver) continue;
      
      let w = 0.00075;
      let l = 0.00075;
      let h = 25 + Math.floor(rand * 50); // height 25..75
      let type: 'standard' | 'tiered' | 'tower' = 'standard';
      
      if (rand > 0.85) {
        type = 'tower';
        h = 75 + Math.floor(rand * 45); // super tall towers
        w = 0.00065;
        l = 0.00065;
      } else if (rand > 0.65) {
        type = 'tiered';
        h = 50 + Math.floor(rand * 35); // tiered penthouse buildings
        w = 0.0008;
        l = 0.0008;
      }
      
      list.push({
        coords: candidate,
        w,
        l,
        h,
        type
      });
    }
  }
  
  // Explicitly add Koramangala BDA Complex
  list.push({
    coords: bdaCenter,
    w: 0.00095,
    l: 0.00095,
    h: 70,
    type: 'tiered',
    name: 'KORAMANGALA BDA COMPLEX'
  });

  // Painter's Algorithm Depth-Sorting
  // Sort descending by depth: higher depth (background, North/East) drawn first.
  list.sort((a, b) => {
    const depthA = a.coords[0] + a.coords[1] * 0.5;
    const depthB = b.coords[0] + b.coords[1] * 0.5;
    return depthB - depthA;
  });
  
  return list;
};

const CITY_BUILDINGS_GPS = generateProceduralBuildings();

type RouteKey = keyof typeof SIMULATED_ROUTES;

const generateInterpolatedPath = (routeData: typeof SIMULATED_ROUTES.nightWalk) => {
  const interpolated: TelemetryPoint[] = [];
  const stepsPerSegment = 30; // 30 steps of 150ms = 4.5 seconds per segment

  for (let i = 0; i < routeData.path.length - 1; i++) {
    const p1 = routeData.path[i];
    const p2 = routeData.path[i + 1];

    for (let step = 0; step < stepsPerSegment; step++) {
      const t = step / stepsPerSegment;
      
      const lat = p1.coords[0] + (p2.coords[0] - p1.coords[0]) * t;
      const lng = p1.coords[1] + (p2.coords[1] - p1.coords[1]) * t;

      const bearing = p1.bearing + (p2.bearing - p1.bearing) * t;
      const speedKmh = p1.speedKmh + (p2.speedKmh - p1.speedKmh) * t;
      const accuracyMeters = p1.accuracyMeters + (p2.accuracyMeters - p1.accuracyMeters) * t;
      const altitude = Math.round(p1.altitude + (p2.altitude - p1.altitude) * t);
      const batteryLevel = Math.round(p1.batteryLevel + (p2.batteryLevel - p1.batteryLevel) * t);
      
      const accelerometer: [number, number, number] = [
        p1.accelerometer[0] + (p2.accelerometer[0] - p1.accelerometer[0]) * t,
        p1.accelerometer[1] + (p2.accelerometer[1] - p1.accelerometer[1]) * t,
        p1.accelerometer[2] + (p2.accelerometer[2] - p1.accelerometer[2]) * t,
      ];

      const gyroscope: [number, number, number] = [
        p1.gyroscope[0] + (p2.gyroscope[0] - p1.gyroscope[0]) * t,
        p1.gyroscope[1] + (p2.gyroscope[1] - p1.gyroscope[1]) * t,
        p1.gyroscope[2] + (p2.gyroscope[2] - p1.gyroscope[2]) * t,
      ];

      const ambientDb = p1.ambientDb + (p2.ambientDb - p1.ambientDb) * t;

      interpolated.push({
        coords: [lat, lng],
        bearing,
        speedKmh,
        accuracyMeters,
        altitude,
        streetName: t < 0.5 ? p1.streetName : p2.streetName,
        satellites: p1.satellites,
        batteryLevel,
        accelerometer,
        gyroscope,
        ambientDb,
      });
    }
  }

  // Push the final point
  interpolated.push(routeData.path[routeData.path.length - 1]);
  return interpolated;
};

export default function App() {
  // Theme & Section States
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');
  const [activeTab, setActiveTab] = useState<'commuter' | 'social' | 'enterprise'>('commuter');
  const [activeFaq, setActiveFaq] = useState<number | null>(null);
  const [showScrollTop, setShowScrollTop] = useState(false);

  // Map & Simulation States
  const [selectedRoute, setSelectedRoute] = useState<RouteKey>('nightWalk');
  const [currentPath, setCurrentPath] = useState<TelemetryPoint[]>(() => generateInterpolatedPath(SIMULATED_ROUTES.nightWalk));
  const [simIndex, setSimIndex] = useState(0);
  const [isSimulating, setIsSimulating] = useState(false);
  const [simulationLogs, setSimulationLogs] = useState<string[]>([]);
  const [viewRawJson, setViewRawJson] = useState(false);
  const [mapType, setMapType] = useState<'streets' | 'satellite'>('streets');
  const activePoint = currentPath[simIndex] || currentPath[0];

  // Interactive Bento Box States
  const [pin, setPin] = useState('');
  const [duressTriggered, setDuressTriggered] = useState(false);
  const [callState, setCallState] = useState<'idle' | 'ringing' | 'connected'>('ringing');
  const [callSeconds, setCallSeconds] = useState(0);

  // Developer Code Sandbox Tab State
  const [activeCodeTab, setActiveCodeTab] = useState<'kotlin' | 'java'>('kotlin');

  // 3D/2D City Path Canvas references
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [zoomScale, setZoomScale] = useState<number>(1.2);

  // Theme Sync
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  // Scroll-to-top visibility
  useEffect(() => {
    const handleScroll = () => setShowScrollTop(window.scrollY > 400);
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  // Decoy Call Connected Timer
  useEffect(() => {
    let interval: any;
    if (callState === 'connected') {
      interval = setInterval(() => {
        setCallSeconds((prev) => prev + 1);
      }, 1000);
    } else {
      setCallSeconds(0);
    }
    return () => clearInterval(interval);
  }, [callState]);

  // 60FPS Canvas Telemetry Animation Loop
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animationFrameId: number;

    const isSonar = mapType === 'satellite';

    // Helper to draw a single 3D extruded box with side shading and sheared window light grids
    const draw3DBlock = (
      basePt: { x: number; y: number },
      pixelW: number,
      pixelL: number,
      pixelH: number
    ) => {
      const zShiftX = pixelH * 0.25;
      const zShiftY = -pixelH * 0.45;

      const tX = basePt.x + zShiftX;
      const tY = basePt.y + zShiftY;

      // Base footprint
      ctx.beginPath();
      ctx.moveTo(basePt.x, basePt.y);
      ctx.lineTo(basePt.x + pixelW, basePt.y);
      ctx.lineTo(basePt.x + pixelW, basePt.y + pixelL);
      ctx.lineTo(basePt.x, basePt.y + pixelL);
      ctx.closePath();
      ctx.fillStyle = isSonar ? '#020e06' : '#0a0a0f';
      ctx.fill();

      // Right Face (Side Face)
      ctx.beginPath();
      ctx.moveTo(basePt.x + pixelW, basePt.y);
      ctx.lineTo(basePt.x + pixelW, basePt.y + pixelL);
      ctx.lineTo(tX + pixelW, tY + pixelL);
      ctx.lineTo(tX + pixelW, tY);
      ctx.closePath();
      ctx.fillStyle = isSonar ? 'rgba(0, 230, 135, 0.08)' : 'rgba(20, 22, 34, 0.85)';
      ctx.fill();
      ctx.strokeStyle = isSonar ? 'rgba(0, 230, 135, 0.15)' : 'rgba(255, 255, 255, 0.03)';
      ctx.stroke();

      // Front Face
      ctx.beginPath();
      ctx.moveTo(basePt.x, basePt.y + pixelL);
      ctx.lineTo(basePt.x + pixelW, basePt.y + pixelL);
      ctx.lineTo(tX + pixelW, tY + pixelL);
      ctx.lineTo(tX, tY + pixelL);
      ctx.closePath();
      ctx.fillStyle = isSonar ? 'rgba(0, 230, 135, 0.12)' : 'rgba(26, 28, 44, 0.9)';
      ctx.fill();
      ctx.stroke();

      // Draw rows of windows on the Front Face
      if (!isSonar && pixelH > 20) {
        ctx.fillStyle = 'rgba(255, 215, 0, 0.65)'; // glowing yellow lights
        const cols = Math.floor(pixelW / 8);
        const rows = Math.floor(pixelH / 10);
        for (let r = 1; r < rows; r++) {
          const yOffset = (r / rows) * pixelH;
          const faceY = basePt.y + pixelL - yOffset * 0.45;
          const faceX = basePt.x + yOffset * 0.25;

          for (let c = 1; c < cols; c++) {
            const xOffset = (c / cols) * pixelW;
            ctx.fillRect(faceX + xOffset, faceY - 1.5, 1.5, 1.5);
          }
        }
      }

      // Top Face
      ctx.beginPath();
      ctx.moveTo(tX, tY);
      ctx.lineTo(tX + pixelW, tY);
      ctx.lineTo(tX + pixelW, tY + pixelL);
      ctx.lineTo(tX, tY + pixelL);
      ctx.closePath();
      ctx.fillStyle = isSonar ? 'rgba(0, 230, 135, 0.18)' : 'rgba(34, 38, 58, 0.95)';
      ctx.fill();
      ctx.stroke();

      // Highlight Top Rim
      ctx.strokeStyle = isSonar ? 'rgba(0, 230, 135, 0.5)' : 'rgba(110, 125, 175, 0.45)';
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(tX, tY);
      ctx.lineTo(tX + pixelW, tY);
      ctx.lineTo(tX + pixelW, tY + pixelL);
      ctx.lineTo(tX, tY + pixelL);
      ctx.closePath();
      ctx.stroke();
    };

    const render = () => {
      const width = canvas.width;
      const height = canvas.height;

      const activePt = currentPath[simIndex] || currentPath[0];
      if (!activePt) {
        animationFrameId = requestAnimationFrame(render);
        return;
      }

      // Clear Canvas
      ctx.fillStyle = isSonar ? '#020804' : '#050508';
      ctx.fillRect(0, 0, width, height);

      // Coordinate Projection helper centered on activePoint
      const project = (coords: [number, number]) => {
        const latDiff = coords[0] - activePt.coords[0];
        const lngDiff = coords[1] - activePt.coords[1];
        const scale = 58000 * zoomScale;
        return {
          x: (width / 2) + lngDiff * scale,
          y: (height / 2) - latDiff * scale
        };
      };

      // Draw Grid Lines (moving dynamically relative to the center)
      ctx.strokeStyle = isSonar ? 'rgba(0, 230, 135, 0.05)' : 'rgba(255, 255, 255, 0.02)';
      ctx.lineWidth = 1;
      const gridSpacing = 40 * zoomScale;
      
      const scaleVal = 58000 * zoomScale;
      const gridOffsetX = (width / 2 - activePt.coords[1] * scaleVal) % gridSpacing;
      const gridOffsetY = (height / 2 + activePt.coords[0] * scaleVal) % gridSpacing;

      // Draw vertical lines
      for (let x = gridOffsetX; x < width + gridSpacing; x += gridSpacing) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, height);
        ctx.stroke();
      }
      // Draw horizontal lines
      for (let y = gridOffsetY; y < height + gridSpacing; y += gridSpacing) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
        ctx.stroke();
      }

      // 1. Draw River (Water body / Koramangala Canal)
      if (CITY_RIVER.length > 1) {
        ctx.strokeStyle = isSonar ? 'rgba(0, 120, 255, 0.08)' : 'rgba(24, 74, 134, 0.16)';
        ctx.lineWidth = 36 * zoomScale;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        CITY_RIVER.forEach((coords, i) => {
          const pt = project(coords);
          if (i === 0) ctx.moveTo(pt.x, pt.y);
          else ctx.lineTo(pt.x, pt.y);
        });
        ctx.stroke();

        // River Inner Flow Line
        ctx.strokeStyle = isSonar ? 'rgba(0, 120, 255, 0.15)' : 'rgba(24, 74, 134, 0.28)';
        ctx.lineWidth = 10 * zoomScale;
        ctx.beginPath();
        CITY_RIVER.forEach((coords, i) => {
          const pt = project(coords);
          if (i === 0) ctx.moveTo(pt.x, pt.y);
          else ctx.lineTo(pt.x, pt.y);
        });
        ctx.stroke();

        // Rotated Waterway Label (Koramangala Canal)
        if (zoomScale > 0.8) {
          const labelIndex = Math.floor(CITY_RIVER.length / 2);
          const p1 = project(CITY_RIVER[labelIndex - 1]);
          const p2 = project(CITY_RIVER[labelIndex]);
          
          const midX = (p1.x + p2.x) / 2;
          const midY = (p1.y + p2.y) / 2;
          
          if (midX > 10 && midX < width - 10 && midY > 10 && midY < height - 10) {
            let angle = Math.atan2(p2.y - p1.y, p2.x - p1.x);
            if (angle > Math.PI / 2 || angle < -Math.PI / 2) {
              angle += Math.PI;
            }
            
            ctx.save();
            ctx.translate(midX, midY);
            ctx.rotate(angle);
            ctx.fillStyle = isSonar ? 'rgba(0, 120, 255, 0.65)' : 'rgba(24, 74, 134, 0.7)';
            ctx.font = 'bold 7.5px var(--font-mono)';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText("KORAMANGALA CANAL", 0, 0);
            ctx.restore();
          }
        }
      }

      // 2. Draw Park Area (Wipro Park)
      const parkCoords: [number, number] = [12.9320, 77.6160];
      const parkPt = project(parkCoords);
      const parkRadius = 0.0022 * 58000 * zoomScale;
      
      ctx.fillStyle = isSonar ? 'rgba(0, 230, 135, 0.03)' : 'rgba(30, 160, 90, 0.06)';
      ctx.strokeStyle = isSonar ? 'rgba(0, 230, 135, 0.08)' : 'rgba(30, 160, 90, 0.18)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(parkPt.x, parkPt.y, parkRadius, 0, 2 * Math.PI);
      ctx.fill();
      ctx.stroke();
      
      // Park Label
      ctx.fillStyle = isSonar ? 'rgba(0, 230, 135, 0.45)' : 'rgba(30, 160, 90, 0.6)';
      ctx.font = '8px var(--font-mono)';
      ctx.textAlign = 'center';
      ctx.fillText("WIPRO PARK", parkPt.x, parkPt.y);

      // Trees inside park
      if (zoomScale > 0.8) {
        const trees = [
          { dx: -20, dy: -15 }, { dx: 25, dy: -20 }, { dx: -15, dy: 25 },
          { dx: 20, dy: 15 }, { dx: 0, dy: -25 }, { dx: -30, dy: 5 }
        ];
        trees.forEach(t => {
          const tx = parkPt.x + t.dx * zoomScale;
          const ty = parkPt.y + t.dy * zoomScale;
          const dist = Math.sqrt(t.dx * t.dx + t.dy * t.dy);
          if (dist * zoomScale < parkRadius) {
            ctx.fillStyle = isSonar ? 'rgba(0, 230, 135, 0.15)' : 'rgba(30, 160, 90, 0.35)';
            ctx.beginPath();
            ctx.arc(tx, ty, 3 * zoomScale, 0, 2 * Math.PI);
            ctx.fill();
          }
        });
      }

      // 3. Draw Road Network (Asphalt lines + borders + lane markings + rotated text labels)
      CITY_ROADS.forEach((road) => {
        if (road.path.length < 2) return;
        
        const isSelected = road.name === (selectedRoute === 'nightWalk' ? '80 Feet Rd' : 'Sarjapur Main Rd');

        // Road Border outline
        ctx.strokeStyle = isSonar 
          ? 'rgba(0, 230, 135, 0.08)' 
          : (isSelected ? 'rgba(232, 53, 74, 0.25)' : 'rgba(30, 30, 45, 0.9)');
        ctx.lineWidth = (road.width + 2) * zoomScale;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        road.path.forEach((coords, i) => {
          const pt = project(coords);
          if (i === 0) ctx.moveTo(pt.x, pt.y);
          else ctx.lineTo(pt.x, pt.y);
        });
        ctx.stroke();

        // Road Asphalt fill
        ctx.strokeStyle = isSonar 
          ? 'rgba(0, 230, 135, 0.04)' 
          : (isSelected ? 'rgba(25, 20, 30, 0.95)' : 'rgba(15, 15, 22, 0.95)');
        ctx.lineWidth = road.width * zoomScale;
        ctx.beginPath();
        road.path.forEach((coords, i) => {
          const pt = project(coords);
          if (i === 0) ctx.moveTo(pt.x, pt.y);
          else ctx.lineTo(pt.x, pt.y);
        });
        ctx.stroke();

        // Lane markings
        if (road.dashed && road.width > 5) {
          ctx.strokeStyle = isSonar ? 'rgba(0, 230, 135, 0.25)' : 'rgba(255, 255, 255, 0.12)';
          ctx.lineWidth = 1 * zoomScale;
          ctx.setLineDash([6 * zoomScale, 10 * zoomScale]);
          ctx.beginPath();
          road.path.forEach((coords, i) => {
            const pt = project(coords);
            if (i === 0) ctx.moveTo(pt.x, pt.y);
            else ctx.lineTo(pt.x, pt.y);
          });
          ctx.stroke();
          ctx.setLineDash([]);
        }

        // Rotated Street Label text
        if (zoomScale > 0.8) {
          const labelIndex = Math.floor(road.path.length / 2);
          const p1 = project(road.path[labelIndex - 1]);
          const p2 = project(road.path[labelIndex]);
          
          const midX = (p1.x + p2.x) / 2;
          const midY = (p1.y + p2.y) / 2;
          
          if (midX > 10 && midX < width - 10 && midY > 10 && midY < height - 10) {
            let angle = Math.atan2(p2.y - p1.y, p2.x - p1.x);
            if (angle > Math.PI / 2 || angle < -Math.PI / 2) {
              angle += Math.PI;
            }
            
            ctx.save();
            ctx.translate(midX, midY);
            ctx.rotate(angle);
            ctx.fillStyle = isSonar ? 'rgba(0, 230, 135, 0.55)' : 'rgba(255, 255, 255, 0.35)';
            ctx.font = '7.5px var(--font-mono)';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'bottom';
            ctx.fillText(road.name, 0, -3 * zoomScale);
            ctx.restore();
          }
        }
      });

      const routeData = SIMULATED_ROUTES[selectedRoute];

      // 4. Draw Safe Travel Corridor Ribbon (Holographic Green)
      if (routeData.expectedPath.length > 1) {
        ctx.strokeStyle = isSonar ? 'rgba(0, 230, 135, 0.16)' : 'rgba(0, 230, 135, 0.12)';
        ctx.lineWidth = 22 * zoomScale;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        routeData.expectedPath.forEach((coords, i) => {
          const pt = project(coords);
          if (i === 0) ctx.moveTo(pt.x, pt.y);
          else ctx.lineTo(pt.x, pt.y);
        });
        ctx.stroke();

        ctx.strokeStyle = isSonar ? 'rgba(0, 230, 135, 0.35)' : 'rgba(0, 230, 135, 0.28)';
        ctx.lineWidth = 1.5 * zoomScale;
        ctx.setLineDash([4, 6]);
        ctx.beginPath();
        routeData.expectedPath.forEach((coords, i) => {
          const pt = project(coords);
          if (i === 0) ctx.moveTo(pt.x, pt.y);
          else ctx.lineTo(pt.x, pt.y);
        });
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // 5. Draw Geofenced Safety Zones (Rings)
      const geofences = [
        { coords: [12.9340, 77.6150] as [number, number], radius: 0.0016, name: "Transit Hub A", type: "hub" },
        { coords: [12.9372, 77.6205] as [number, number], radius: 0.0012, name: "Safe Haven B", type: "safe" },
        { coords: [12.9302, 77.6110] as [number, number], radius: 0.0015, name: "Escort Route C", type: "hub" },
        { coords: [12.9268, 77.6075] as [number, number], radius: 0.0018, name: "High Alert Zone D", type: "alert" }
      ];

      geofences.forEach((geo) => {
        const pt = project(geo.coords);
        const pixelRadius = geo.radius * 58000 * zoomScale;
        const timeFactor = Date.now() / 1000;
        
        const pulseRatio = 1 + Math.sin(timeFactor * 3.5 + geo.coords[0] * 1000) * 0.04;
        ctx.strokeStyle = geo.type === 'alert' ? 'rgba(232, 53, 74, 0.25)' : 'rgba(0, 230, 135, 0.25)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, pixelRadius * pulseRatio, 0, 2 * Math.PI);
        ctx.stroke();

        ctx.strokeStyle = geo.type === 'alert' ? 'rgba(232, 53, 74, 0.12)' : 'rgba(0, 230, 135, 0.12)';
        ctx.setLineDash([3, 5]);
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, pixelRadius + 6, 0, 2 * Math.PI);
        ctx.stroke();
        ctx.setLineDash([]);

        const gradient = ctx.createRadialGradient(pt.x, pt.y, 0, pt.x, pt.y, pixelRadius);
        if (geo.type === 'alert') {
          gradient.addColorStop(0, 'rgba(232, 53, 74, 0.03)');
          gradient.addColorStop(1, 'rgba(232, 53, 74, 0.0)');
        } else {
          gradient.addColorStop(0, 'rgba(0, 230, 135, 0.03)');
          gradient.addColorStop(1, 'rgba(0, 230, 135, 0.0)');
        }
        ctx.fillStyle = gradient;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, pixelRadius, 0, 2 * Math.PI);
        ctx.fill();

        ctx.fillStyle = isSonar ? 'rgba(0, 230, 135, 0.45)' : 'rgba(255, 255, 255, 0.35)';
        ctx.font = '8px var(--font-mono)';
        ctx.fillText(geo.name, pt.x - 30, pt.y - pixelRadius - 8);
      });

      // 6. Draw Actual Route History Crimson Trail
      if (simIndex > 0) {
        ctx.strokeStyle = '#E8354A';
        ctx.lineWidth = 3.5;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        
        ctx.shadowBlur = 6;
        ctx.shadowColor = '#E8354A';
        
        ctx.beginPath();
        for (let i = 0; i <= simIndex; i++) {
          const pt = project(currentPath[i].coords);
          if (i === 0) ctx.moveTo(pt.x, pt.y);
          else ctx.lineTo(pt.x, pt.y);
        }
        ctx.stroke();
        ctx.shadowBlur = 0;
      }

      // 7. Draw 3D Buildings (Skyscrapers, tiered towers with flashing spires, warm windows)
      CITY_BUILDINGS_GPS.forEach((b) => {
        const basePt = project(b.coords);
        const scale = 58000 * zoomScale;
        const pixelW = b.w * scale;
        const pixelL = b.l * scale;
        const pixelH = b.h * zoomScale;

        if (b.type === 'tiered') {
          // Tiered Penthouse
          draw3DBlock(basePt, pixelW, pixelL, pixelH * 0.55);
          
          const topCoords = [b.coords[0] + b.l * 0.15, b.coords[1] + b.w * 0.15] as [number, number];
          const topPt = project(topCoords);
          draw3DBlock(topPt, pixelW * 0.7, pixelL * 0.7, pixelH);
        } else if (b.type === 'tower') {
          // Skyscraper with glowing red spire warning beacon
          draw3DBlock(basePt, pixelW, pixelL, pixelH);
          
          const zShiftX = pixelH * 0.25;
          const zShiftY = -pixelH * 0.45;
          const topCenterX = basePt.x + zShiftX + pixelW / 2;
          const topCenterY = basePt.y + zShiftY + pixelL / 2;
          
          ctx.strokeStyle = isSonar ? 'rgba(0, 230, 135, 0.8)' : '#E8354A';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(topCenterX, topCenterY);
          ctx.lineTo(topCenterX, topCenterY - 18 * zoomScale);
          ctx.stroke();
          
          if (Math.sin(Date.now() / 200) > 0) {
            ctx.fillStyle = isSonar ? '#00E687' : '#E8354A';
            ctx.beginPath();
            ctx.arc(topCenterX, topCenterY - 18 * zoomScale, 2 * zoomScale, 0, 2 * Math.PI);
            ctx.fill();
          }
        } else {
          // Standard corporate building block
          draw3DBlock(basePt, pixelW, pixelL, pixelH);
        }

        // Render premium custom building label if named
        if (b.name) {
          const isTiered = b.type === 'tiered';
          const topCoords = isTiered 
            ? [b.coords[0] + b.l * 0.15, b.coords[1] + b.w * 0.15] as [number, number]
            : b.coords;
          const topPt = project(topCoords);
          const blockW = isTiered ? pixelW * 0.7 : pixelW;
          const blockL = isTiered ? pixelL * 0.7 : pixelL;
          
          const zShiftX = pixelH * 0.25;
          const zShiftY = -pixelH * 0.45;
          const topCenterX = topPt.x + zShiftX + blockW / 2;
          const topCenterY = topPt.y + zShiftY + blockL / 2;
          
          const labelY = topCenterY - 15 * zoomScale;
          
          ctx.save();
          ctx.font = 'bold 8px var(--font-mono)';
          ctx.textAlign = 'center';
          
          const textWidth = ctx.measureText(b.name).width;
          const padX = 6;
          const padY = 3.5;
          
          // Draw dark capsule background
          ctx.fillStyle = isSonar ? 'rgba(2, 12, 5, 0.95)' : 'rgba(8, 8, 12, 0.95)';
          ctx.strokeStyle = isSonar ? '#00E687' : 'rgba(232, 53, 74, 0.95)';
          ctx.lineWidth = 1.2;
          
          const rectX = topCenterX - textWidth / 2 - padX;
          const rectY = labelY - 8 - padY;
          const rectW = textWidth + padX * 2;
          const rectH = 12 + padY * 2;
          
          ctx.beginPath();
          ctx.roundRect(rectX, rectY, rectW, rectH, 3.5);
          ctx.fill();
          ctx.stroke();
          
          // Thin vertical pointing line from badge to building top
          ctx.strokeStyle = isSonar ? 'rgba(0, 230, 135, 0.5)' : 'rgba(232, 53, 74, 0.5)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(topCenterX, rectY + rectH);
          ctx.lineTo(topCenterX, topCenterY);
          ctx.stroke();
          
          // Small glowing anchor dot
          ctx.fillStyle = isSonar ? '#00E687' : '#E8354A';
          ctx.beginPath();
          ctx.arc(topCenterX, topCenterY, 2 * zoomScale, 0, 2 * Math.PI);
          ctx.fill();
          
          // Draw the text
          ctx.fillStyle = isSonar ? '#00E687' : '#FFFFFF';
          ctx.fillText(b.name, topCenterX, labelY + 1);
          ctx.restore();
        }
      });

      // 8. Sonar Scan revolving sweep line
      if (isSonar) {
        const sweepAngle = (Date.now() / 1200) % (2 * Math.PI);
        const sweepLen = Math.max(width, height);
        ctx.strokeStyle = 'rgba(0, 230, 135, 0.15)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(width / 2, height / 2);
        ctx.lineTo(width / 2 + Math.cos(sweepAngle) * sweepLen, height / 2 + Math.sin(sweepAngle) * sweepLen);
        ctx.stroke();
      }

      // 9. Pulsing GPS Locator target core (centered)
      const cursorPt = { x: width / 2, y: height / 2 };
      const stepsPerSegment = 30;
      const currentSegmentIndex = Math.min(
        Math.floor(simIndex / stepsPerSegment),
        routeData.path.length - 1
      );
      const isAnomaly = (selectedRoute === 'cabRide' && currentSegmentIndex >= 3) || 
                        (selectedRoute === 'nightWalk' && currentSegmentIndex >= 2);
      const cursorColor = isAnomaly ? '#E8354A' : '#00E687';

      const accuracyRadius = activePt.accuracyMeters * 0.45 * zoomScale;
      ctx.strokeStyle = cursorColor;
      ctx.lineWidth = 1.2;
      ctx.setLineDash([2, 4]);
      ctx.beginPath();
      ctx.arc(cursorPt.x, cursorPt.y, accuracyRadius, 0, 2 * Math.PI);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = isAnomaly ? 'rgba(232, 53, 74, 0.08)' : 'rgba(0, 230, 135, 0.08)';
      ctx.beginPath();
      ctx.arc(cursorPt.x, cursorPt.y, accuracyRadius, 0, 2 * Math.PI);
      ctx.fill();

      const pulseRatio = (Date.now() % 1500) / 1500;
      ctx.strokeStyle = isAnomaly ? `rgba(232, 53, 74, ${0.4 * (1 - pulseRatio)})` : `rgba(0, 230, 135, ${0.4 * (1 - pulseRatio)})`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(cursorPt.x, cursorPt.y, accuracyRadius * pulseRatio, 0, 2 * Math.PI);
      ctx.stroke();

      ctx.shadowBlur = 8;
      ctx.shadowColor = cursorColor;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(cursorPt.x, cursorPt.y, 4.5, 0, 2 * Math.PI);
      ctx.fill();

      ctx.fillStyle = cursorColor;
      ctx.beginPath();
      ctx.arc(cursorPt.x, cursorPt.y, 2.5, 0, 2 * Math.PI);
      ctx.fill();
      ctx.shadowBlur = 0;

      animationFrameId = requestAnimationFrame(render);
    };

    render();

    return () => {
      cancelAnimationFrame(animationFrameId);
    };
  }, [simIndex, selectedRoute, zoomScale, mapType, currentPath]);

  // Map Simulation tick tracker
  useEffect(() => {
    if (!isSimulating) return;

    const routeData = SIMULATED_ROUTES[selectedRoute];
    const maxSteps = currentPath.length;
    const stepsPerSegment = 30;

    const interval = setInterval(() => {
      setSimIndex((prev) => {
        const next = prev + 1;
        if (next >= maxSteps) {
          setIsSimulating(false);
          clearInterval(interval);
          return prev;
        }

        // Map high-res step to corresponding log segment
        const currentSegmentIndex = Math.min(
          Math.floor(next / stepsPerSegment),
          routeData.path.length - 1
        );
        if (currentSegmentIndex < routeData.telemetryLogs.length) {
          setSimulationLogs(routeData.telemetryLogs.slice(0, currentSegmentIndex + 1));
        }

        return next;
      });
    }, 150);

    return () => clearInterval(interval);
  }, [isSimulating, selectedRoute, currentPath]);

  // Restart Path Simulation
  const startSimulation = (routeKey: RouteKey) => {
    setSelectedRoute(routeKey);
    const routeData = SIMULATED_ROUTES[routeKey];
    const highResPath = generateInterpolatedPath(routeData);
    setCurrentPath(highResPath);
    setSimIndex(0);
    setIsSimulating(true);
    setSimulationLogs([routeData.telemetryLogs[0]]);
  };

  const handleZoomIn = () => {
    setZoomScale((prev) => Math.min(prev + 0.2, 3.0));
  };

  const handleZoomOut = () => {
    setZoomScale((prev) => Math.max(prev - 0.2, 0.4));
  };

  // Bento PIN Press logic
  const handleKeypadPress = (val: string) => {
    if (val === 'CLR') {
      setPin('');
      setDuressTriggered(false);
    } else {
      if (pin.length < 4) {
        const newPin = pin + val;
        setPin(newPin);
        if (newPin === '9999') {
          setDuressTriggered(true);
          // Insert a warning directly into telemetry logs stream
          setSimulationLogs((prev) => [
            ...prev,
            "[CRITICAL]: Duress PIN '9999' validated. Initializing silent blackbox backup...",
            "[ESCALATION L2]: Micro-audio streams forwarding encrypted packets to AWS security clusters."
          ]);
        }
      }
    }
  };

  // Helper format for call timers
  const formatCallTime = (secs: number) => {
    const m = Math.floor(secs / 60).toString().padStart(2, '0');
    const s = (secs % 60).toString().padStart(2, '0');
    return `${m}:${s}`;
  };

  // Classify console log lines by severity
  const classifyLog = (log: string): string => {
    if (log.includes('[ESCALATION') || log.includes('[CRITICAL') || log.includes('[ANOMALY')) return 'log-alert';
    if (log.includes('[ALERT')) return 'log-alert';
    if (log.includes('[RESOLVED') || log.includes('RESOLVED')) return 'log-success';
    if (log.includes('Warning') || log.includes('STAGNANT') || log.includes('Triggering')) return 'log-warn';
    return 'log-normal';
  };

  return (
    <div className="main-layout">
      {/* Background Animated Radials */}
      <div className="bg-glow-container">
        <div className="radial-glow-1"></div>
        <div className="radial-glow-2"></div>
      </div>

      {/* Floating Glassmorphic Header */}
      <header className="header">
        <a href="#" className="logo-container">
          <svg style={{ width: '28px', height: '28px', fill: 'var(--red)' }} viewBox="0 0 1024 1024">
            <path d="M719.56,905.95c.72.68,1.05,1.05,1.03,1.22,0,.09-.11.13-.27.14-3.48.02-18.94,0-41.83,0-110.3-1.26-335.09,2.71-363.9-1.89-94.43-17.03-167.79-96.68-177.15-191.68-2.04-19.01-1.4-40.3,1.9-58.75.3-1.3.56-1.74.91-1.81,18.44-.13,383.84.04,501.39-.02,3.42.04,7.94.84,11.59,1.91,38.49,11.59,35.97,65.33-3.41,73.13-87.09,2.55-392.82.03-429.5.92-.28.05-.42.26-.38.85.05.9.57,2.82,1.43,5.56,16.49,53.69,65.71,94.27,122.53,99.03,86.27.65,307.68-1.23,331.09.65,8.28,28.44,21.86,51.7,44.49,70.68l.07.07Z" />
            <path d="M834.84,548.63c-34.2-39.95-82.6-67.45-135.37-74.22-79.51-1-259.81,2.02-289-1.21-48.08-13.36-53.83-79.26-9.21-100.81,2.84-1.56,9.23-3.78,11.42-4.07,22.92-.07,450.67.02,470.97-.03.34-.03.6-.26.86-1.05,3.92-20.48,4.09-44.09,1.45-64.94-12.89-105.88-103.92-190.06-212.41-191.75-95.5-.54-247.36.2-340.82-.09-98.24,9.15-179.11,87.33-193.68,184.14-14.09,85.25,26.11,174.77,99.62,220.43,33.58,21.57,75.69,33.9,117.45,33.65,20.52-.03,236.58.02,312.68,0,68.4-.55,127.42,52.57,139.91,118.12.69,3.04,1.71,6.21,4.04,8.16,2.12,1.89,5.49,2.72,8.44,3.18,21.49,3.19,41.2,11.61,58.02,23.97,1.03.72,2,1.35,2.89,1.8,1.63.83,2.91.97,3.77.19,1.31-1.06,1.64-4.93,1.65-7.26.25-11.06-.33-22.23-1.7-33.03-5.33-42.71-23.5-83.14-50.86-115.04l-.13-.16ZM308.84,369.49c-10.33,22.63-13.69,48.76-9.75,73.27.68,4.3,1.59,8.57,2.7,12.77.46,1.87,1.2,4.39,1.05,5.95-.33,4.11-5.92.93-8.29-.15-23.79-11.78-43.84-30.08-57.88-52.61-55.73-88.86.44-209.13,106.26-219.75,5.99-.55,10.32-.78,15.28-.81,80.71-.04,292.67.03,315.26,0,62.34-.71,118.43,41.31,136.61,99.49.95,2.95,1.93,5.73.82,5.88-19.28.05-280.31-.02-353.98,0-8.22,0-15.14,0-20.46,0-55.71-3.35-104.96,26.18-127.54,75.76l-.09.19Z" />
            <path d="M865.28,748.45c-14.93-14.68-35.17-23.01-55.95-22.07-23.66-.06-46.37,12.55-59.86,31.85-36.52,53.36,11.7,118.39,55.12,151.62,2.13,1.69,4.82,3.49,7.32,3.75,2.83.37,5.56-1.2,7.78-3.07,16.3-14.15,33.45-32.27,46.31-52.06,23.04-33.81,31.33-78.18-.56-109.86l-.16-.16ZM833.87,820.15c-27.2,32.01-72.07-13.23-40.04-40.64,16.46-13.33,41.47-2.73,45.55,17.29,1.72,7.36-.06,16.8-5.36,23.15l-.15.19Z" />
          </svg>
          <span className="logo-title">SAFE<span>ROAM</span></span>
        </a>
        <nav className="navbar">
          <a href="#features" className="nav-link">Features</a>
          <a href="#telemetry" className="nav-link">Telemetry</a>
          <a href="#escalation" className="nav-link">Waterfall</a>
          <a href="#codebase" className="nav-link">Architecture</a>
          <a href="#github-links" className="nav-link">Sources</a>
          <a href="#faq" className="nav-link">FAQ</a>
        </nav>
        <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
          <button
            onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
            className="theme-toggle-btn"
            title={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
          >
            {theme === 'dark' ? (
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="5" />
                <line x1="12" y1="1" x2="12" y2="3" />
                <line x1="12" y1="21" x2="12" y2="23" />
                <line x1="4.22" y1="4.22" x2="5.64" y2="5.64" />
                <line x1="18.36" y1="18.36" x2="19.78" y2="19.78" />
                <line x1="1" y1="12" x2="3" y2="12" />
                <line x1="21" y1="12" x2="23" y2="12" />
                <line x1="4.22" y1="19.78" x2="5.64" y2="18.36" />
                <line x1="18.36" y1="5.64" x2="19.78" y2="4.22" />
              </svg>
            ) : (
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
              </svg>
            )}
          </button>
          <a href="#github-links" className="btn-primary">
            <svg style={{ width: '16px', height: '16px', fill: 'currentColor' }} viewBox="0 0 24 24">
              <path d="M12 0c-6.626 0-12 5.373-12 12 0 5.302 3.438 9.8 8.207 11.387.599.111.793-.261.793-.577v-2.234c-3.338.726-4.033-1.416-4.033-1.416-.546-1.387-1.333-1.756-1.333-1.756-1.089-.745.083-.729.083-.729 1.205.084 1.839 1.237 1.839 1.237 1.07 1.834 2.807 1.304 3.492.997.107-.775.418-1.305.762-1.604-2.665-.305-5.467-1.334-5.467-5.931 0-1.311.469-2.381 1.236-3.221-.124-.303-.535-1.524.117-3.176 0 0 1.008-.322 3.301 1.23.957-.266 1.983-.399 3.003-.404 1.02.005 2.047.138 3.006.404 2.291-1.552 3.297-1.23 3.297-1.23.653 1.653.242 2.874.118 3.176.77.84 1.235 1.911 1.235 3.221 0 4.609-2.807 5.624-5.479 5.921.43.372.823 1.102.823 2.222v3.293c0 .319.192.694.801.576 4.765-1.589 8.199-6.086 8.199-11.386 0-6.627-5.373-12-12-12z" />
            </svg>
            Get Source
          </a>
        </div>
      </header>

      {/* Hero Section */}
      <section className="hero-section">
        <div className="hero-status-pill">
          <span className="pulse-dot"></span>
          v2.0 · Trajectory Engine Active · MIT Open Source
        </div>
        <h1>
          Passive monitoring.<br />
          <span className="gradient">Zero buttons required.</span>
        </h1>
        <p>
          SafeRoam runs continuously in the background, validating route coordinates and transit speeds.
          If you stop moving or deviate from your trajectory, our evaluation engine auto-escalates your coordinates—even if you can't reach your device.
        </p>
        <div className="hero-cta-group">
          <a href="http://github.com/vicky-zen/safe-roam-android" target="_blank" rel="noopener noreferrer" className="btn-primary">
            <svg style={{ width: '18px', height: '18px', fill: 'currentColor' }} viewBox="0 0 24 24">
              <path d="M12 0c-6.626 0-12 5.373-12 12 0 5.302 3.438 9.8 8.207 11.387.599.111.793-.261.793-.577v-2.234c-3.338.726-4.033-1.416-4.033-1.416-.546-1.387-1.333-1.756-1.333-1.756-1.089-.745.083-.729.083-.729 1.205.084 1.839 1.237 1.839 1.237 1.07 1.834 2.807 1.304 3.492.997.107-.775.418-1.305.762-1.604-2.665-.305-5.467-1.334-5.467-5.931 0-1.311.469-2.381 1.236-3.221-.124-.303-.535-1.524.117-3.176 0 0 1.008-.322 3.301 1.23.957-.266 1.983-.399 3.003-.404 1.02.005 2.047.138 3.006.404 2.291-1.552 3.297-1.23 3.297-1.23.653 1.653.242 2.874.118 3.176.77.84 1.235 1.911 1.235 3.221 0 4.609-2.807 5.624-5.479 5.921.43.372.823 1.102.823 2.222v3.293c0 .319.192.694.801.576 4.765-1.589 8.199-6.086 8.199-11.386 0-6.627-5.373-12-12-12z" />
            </svg>
            Android Client Repo
          </a>
          <a href="https://github.com/vicky-zen/safe-roam-anomaly" target="_blank" rel="noopener noreferrer" className="btn-secondary">
            <svg style={{ width: '18px', height: '18px', fill: 'currentColor' }} viewBox="0 0 24 24">
              <path d="M12 0c-6.626 0-12 5.373-12 12 0 5.302 3.438 9.8 8.207 11.387.599.111.793-.261.793-.577v-2.234c-3.338.726-4.033-1.416-4.033-1.416-.546-1.387-1.333-1.756-1.333-1.756-1.089-.745.083-.729.083-.729 1.205.084 1.839 1.237 1.839 1.237 1.07 1.834 2.807 1.304 3.492.997.107-.775.418-1.305.762-1.604-2.665-.305-5.467-1.334-5.467-5.931 0-1.311.469-2.381 1.236-3.221-.124-.303-.535-1.524.117-3.176 0 0 1.008-.322 3.301 1.23.957-.266 1.983-.399 3.003-.404 1.02.005 2.047.138 3.006.404 2.291-1.552 3.297-1.23 3.297-1.23.653 1.653.242 2.874.118 3.176.77.84 1.235 1.911 1.235 3.221 0 4.609-2.807 5.624-5.479 5.921.43.372.823 1.102.823 2.222v3.293c0 .319.192.694.801.576 4.765-1.589 8.199-6.086 8.199-11.386 0-6.627-5.373-12-12-12z" />
            </svg>
            Evaluation Engine Repo
          </a>
        </div>

        {/* Hero Live Stats Strip */}
        <div className="hero-stats-strip">
          <div className="hero-stat">
            <span className="hero-stat-val red">14,200+</span>
            <span className="hero-stat-lbl">Journeys Protected</span>
          </div>
          <div className="hero-stat">
            <span className="hero-stat-val green">99.7%</span>
            <span className="hero-stat-lbl">Alert Uptime SLA</span>
          </div>
          <div className="hero-stat">
            <span className="hero-stat-val teal">&lt; 3ms</span>
            <span className="hero-stat-lbl">Avg Alert Latency</span>
          </div>
          <div className="hero-stat">
            <span className="hero-stat-val amber">MIT</span>
            <span className="hero-stat-lbl">Open Source License</span>
          </div>
        </div>

        {/* Scroll Chevron */}
        <div className="scroll-chevron">
          <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="6 9 12 15 18 9" />
          </svg>
        </div>

        {/* Social Proof / Security Badges Grid */}
        <div className="trust-badges-container">
          <div className="trust-badge-card">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><rect x="3" y="11" width="18" height="11" rx="2" ry="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" /></svg>
            AES-256 GCM Local Shield
          </div>
          <div className="trust-badge-card">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" /></svg>
            Zero-Knowledge Design
          </div>
          <div className="trust-badge-card">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><circle cx="12" cy="12" r="10" /><path d="M12 6v6l4 2" /></svg>
            Real-Time GPS Anomaly Logs
          </div>
          <div className="trust-badge-card">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12" /></svg>
            Passive Heartbeat Monitoring
          </div>
        </div>
      </section>

      {/* Bento Grid Section */}
      <section className="bento-section" id="features">
        <span className="section-tag">Capabilities</span>
        <h2 className="title" style={{ textAlign: 'center' }}>Passive Safety Abstractions</h2>
        <p className="sub_title" style={{ textAlign: 'center', marginBottom: '40px' }}>Experience premium security modules built to protect without active intervention.</p>

        <div className="bento-grid">
          {/* Box 1: Duress PIN Keypad Sandbox */}
          <div className="bento-card bento-card-span-4">
            <div className="bento-visual">
              {duressTriggered && (
                <div className="duress-alert-banner">
                  ⚠ DURESS ACTIVE — SILENT SOS DISPATCHED
                </div>
              )}
              <div className="keypad-shell">
                <div className={`keypad-screen${duressTriggered ? ' alarm' : ''}`}>
                  {duressTriggered ? 'SOS ACTIVE' : (pin ? '*'.repeat(pin.length) : 'ENTER PIN')}
                </div>
                <div className="keypad-grid">
                  {['1', '2', '3', '4', '5', '6', '7', '8', '9', 'CLR', '0', '9'].map((digit, i) => (
                    <button
                      key={i}
                      onClick={() => handleKeypadPress(digit)}
                      className="keypad-btn"
                    >
                      {digit}
                    </button>
                  ))}
                </div>
              </div>
            </div>
            <div className="bento-card-content">
              <h3>
                <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" style={{ color: 'var(--red)' }}><rect x="3" y="11" width="18" height="11" rx="2" ry="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" /></svg>
                Duress PIN Simulator
              </h3>
              <p>Enter a decoy PIN to open a mock interface while silently dispatching distress alerts and real-time telemetry to emergency contacts.</p>
            </div>
          </div>

          {/* Box 2: Decoy Incoming Call Simulator */}
          <div className="bento-card bento-card-span-4">
            <div className="bento-visual">
              {callState === 'idle' ? (
                <button className="btn-primary" onClick={() => setCallState('ringing')}>
                  Simulate Decoy Call
                </button>
              ) : (
                <div className="phone-decoy-screen">
                  <div className="decoy-header">
                    <div className="decoy-avatar-circle">
                      <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" /><circle cx="12" cy="7" r="4" /></svg>
                    </div>
                    <div className="decoy-name">Mom</div>
                    <div className={`decoy-status ${callState === 'ringing' ? 'ringing' : ''}`}>
                      {callState === 'ringing' ? "INCOMING CALL..." : `Connected (${formatCallTime(callSeconds)})`}
                    </div>
                  </div>
                  {callState === 'connected' && (
                    <div className="decoy-waveform">
                      <div className="decoy-waveform-bar"></div>
                      <div className="decoy-waveform-bar"></div>
                      <div className="decoy-waveform-bar"></div>
                      <div className="decoy-waveform-bar"></div>
                      <div className="decoy-waveform-bar"></div>
                      <div className="decoy-waveform-bar"></div>
                      <div className="decoy-waveform-bar"></div>
                    </div>
                  )}
                  <div className="decoy-actions">
                    <button className="decoy-btn decline" onClick={() => setCallState('idle')}>
                      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M10.68 13.31a16 16 0 0 0 3.41 2.6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7 2 2 0 0 1 1.72 2v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91z" /></svg>
                    </button>
                    {callState === 'ringing' && (
                      <button className="decoy-btn accept" onClick={() => setCallState('connected')}>
                        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M10.68 13.31a16 16 0 0 0 3.41 2.6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7 2 2 0 0 1 1.72 2v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91z" /></svg>
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
            <div className="bento-card-content">
              <h3>
                <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" style={{ color: 'var(--green)' }}><path d="M10.68 13.31a16 16 0 0 0 3.41 2.6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7 2 2 0 0 1 1.72 2v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91z" /></svg>
                Decoy Ringing Shield
              </h3>
              <p>Trigger simulated incoming phone calls with custom timers and synthetic voice tracks to establish a clean exit from uncomfortable situations.</p>
            </div>
          </div>

          {/* Box 3: Journey Broadcast */}
          <div className="bento-card bento-card-span-4">
            <div className="bento-visual">
              <div className="broadcast-container" style={{ width: '100%', padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span className="broadcast-live-badge">
                    <span className="broadcast-live-dot"></span>
                    BROADCASTING LIVE
                  </span>
                  <span style={{ fontFamily: 'var(--font-mono)', fontSize: '9px', color: 'var(--green)' }}>AES-128</span>
                </div>
                
                {/* Simulated Link Card */}
                <div className="broadcast-link-card">
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', overflow: 'hidden' }}>
                    <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="var(--muted)" strokeWidth="2.5"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>
                    <span className="broadcast-url">saferoam.app/track/sh_7f2b9a...</span>
                  </div>
                  <div className="broadcast-copy-btn">
                    Copy
                  </div>
                </div>

                {/* Active Viewers Section */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginTop: '4px' }}>
                  <div style={{ fontSize: '9px', color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '0.5px', fontWeight: 600 }}>
                    Active Viewers (2 online)
                  </div>
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <div className="viewer-chip online">
                      <span className="viewer-avatar">👩</span>
                      <span className="viewer-name">Sister</span>
                    </div>
                    <div className="viewer-chip online">
                      <span className="viewer-avatar">👨</span>
                      <span className="viewer-name">Roommate</span>
                    </div>
                    <div className="viewer-chip offline">
                      <span className="viewer-avatar">👵</span>
                      <span className="viewer-name">Mom</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
            <div className="bento-card-content">
              <h3>
                <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" style={{ color: 'var(--green)' }}><path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"/><polyline points="16 6 12 2 8 6"/><line x1="12" y1="2" x2="12" y2="15"/></svg>
                Journey Broadcast
              </h3>
              <p>Share a live tracking link via SMS or WhatsApp, allowing trusted contacts to follow your progress in any browser without app installation.</p>
            </div>
          </div>

          {/* Box 4: Shake-to-SOS */}
          <div className="bento-card bento-card-span-4">
            <div className="bento-visual">
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '12px', padding: '16px' }}>
                {/* Phone shake animation */}
                <div style={{ position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  {/* Ripple rings */}
                  <div style={{ position: 'absolute', width: '90px', height: '90px', borderRadius: '50%', border: '1.5px solid rgba(232,53,74,0.3)', animation: 'waveAvatar 1.6s ease-out infinite 0s' }} />
                  <div style={{ position: 'absolute', width: '70px', height: '70px', borderRadius: '50%', border: '1.5px solid rgba(232,53,74,0.4)', animation: 'waveAvatar 1.6s ease-out infinite 0.4s' }} />
                  <div style={{ position: 'absolute', width: '50px', height: '50px', borderRadius: '50%', border: '1.5px solid rgba(232,53,74,0.5)', animation: 'waveAvatar 1.6s ease-out infinite 0.8s' }} />
                  {/* Phone icon with shake */}
                  <div style={{
                    width: '44px', height: '44px', background: 'rgba(232,53,74,0.1)', border: '2px solid rgba(232,53,74,0.5)',
                    borderRadius: '12px', display: 'flex', alignItems: 'center', justifyContent: 'center',
                    color: 'var(--red-hover)', animation: 'shakePhone 0.4s ease-in-out infinite alternate', zIndex: 1,
                    boxShadow: '0 0 20px rgba(232,53,74,0.3)'
                  }}>
                    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.5">
                      <rect x="5" y="2" width="14" height="20" rx="2" ry="2" /><line x1="12" y1="18" x2="12.01" y2="18" />
                    </svg>
                  </div>
                </div>
                {/* Detection metrics row */}
                <div style={{ display: 'flex', gap: '16px' }}>
                  <div style={{ textAlign: 'center' }}>
                    <div style={{ fontFamily: 'var(--font-mono)', fontSize: '13px', fontWeight: 700, color: 'var(--red-hover)' }}>&gt;25 m/s²</div>
                    <div style={{ fontSize: '9px', color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Threshold</div>
                  </div>
                  <div style={{ textAlign: 'center' }}>
                    <div style={{ fontFamily: 'var(--font-mono)', fontSize: '13px', fontWeight: 700, color: 'var(--amber)' }}>×3</div>
                    <div style={{ fontSize: '9px', color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Shakes</div>
                  </div>
                  <div style={{ textAlign: 'center' }}>
                    <div style={{ fontFamily: 'var(--font-mono)', fontSize: '13px', fontWeight: 700, color: 'var(--green)' }}>1.5s</div>
                    <div style={{ fontSize: '9px', color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Window</div>
                  </div>
                </div>
              </div>
            </div>
            <div className="bento-card-content">
              <h3>
                <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" style={{ color: 'var(--red)' }}><path d="M18 8h1a4 4 0 0 1 0 8h-1" /><path d="M2 8h16v9a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V8z" /><line x1="6" y1="1" x2="6" y2="4" /><line x1="10" y1="1" x2="10" y2="4" /><line x1="14" y1="1" x2="14" y2="4" /></svg>
                Shake-to-SOS
              </h3>
              <p>Detect rapid triple-shake motions to trigger an immediate emergency alert without unlocking your phone or drawing external attention.</p>
            </div>
          </div>

          {/* Box 5: Evidence Journal */}
          <div className="bento-card bento-card-span-4">
            <div className="bento-visual">
              <div style={{ width: '100%', padding: '14px 20px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {/* Journal header */}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                  <span style={{ fontFamily: 'var(--font-mono)', fontSize: '10px', fontWeight: 700, color: 'var(--amber)', textTransform: 'uppercase', letterSpacing: '1px' }}>
                    🔒 Evidence Journal
                  </span>
                  <span style={{ fontFamily: 'var(--font-mono)', fontSize: '9px', color: 'var(--muted)' }}>AES-256</span>
                </div>
                {/* Simulated journal entries */}
                {[
                  { time: '21:47:03', type: 'NOTE', text: 'Driver took alternate route without explanation...', color: 'var(--amber)' },
                  { time: '21:49:11', type: 'AUDIO', text: '0:34 — ambient recording attached', color: 'var(--teal)' },
                  { time: '21:51:58', type: 'PHOTO', text: 'License plate screenshot saved', color: 'var(--purple)' },
                ].map((entry, i) => (
                  <div key={i} style={{
                    background: 'rgba(255,255,255,0.02)', border: '1px solid var(--border)', borderRadius: '8px',
                    padding: '7px 10px', display: 'flex', alignItems: 'center', gap: '8px',
                    animation: `consoleFadeIn 0.4s ease ${i * 0.1}s both`
                  }}>
                    <span style={{ fontFamily: 'var(--font-mono)', fontSize: '9px', color: 'var(--muted)', flexShrink: 0 }}>{entry.time}</span>
                    <span style={{ fontFamily: 'var(--font-mono)', fontSize: '9px', fontWeight: 700, color: entry.color, flexShrink: 0 }}>[{entry.type}]</span>
                    <span style={{ fontSize: '10px', color: 'var(--text)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{entry.text}</span>
                  </div>
                ))}
                {/* Export button */}
                <div style={{
                  display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px',
                  background: 'rgba(168,85,247,0.08)', border: '1px solid rgba(168,85,247,0.25)',
                  borderRadius: '7px', padding: '6px', marginTop: '2px',
                  fontFamily: 'var(--font-mono)', fontSize: '10px', fontWeight: 700, color: 'var(--purple)'
                }}>
                  <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
                  Export signed PDF for legal use
                </div>
              </div>
            </div>
            <div className="bento-card-content">
              <h3>
                <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" style={{ color: 'var(--purple)' }}><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><polyline points="14 2 14 8 20 8" /><line x1="16" y1="13" x2="8" y2="13" /><line x1="16" y1="17" x2="8" y2="17" /><polyline points="10 9 9 9 8 9" /></svg>
                Evidence Journal
              </h3>
              <p>Securely record encrypted text logs, audio clips, and camera snapshots during your trip, ready for export as a signed legal PDF.</p>
            </div>
          </div>

          {/* Box 6: Geofenced Corridors */}
          <div className="bento-card bento-card-span-4">
            <div className="bento-visual">
              <div className="geofence-radar">
                <svg className="geofence-svg" viewBox="0 0 180 180">
                  {/* Background circle */}
                  <circle cx="90" cy="90" r="80" fill="rgba(0,230,135,0.03)" stroke="rgba(0,230,135,0.08)" strokeWidth="1" />

                  {/* Pulsing concentric zone rings */}
                  <circle cx="90" cy="90" r="60" fill="none" stroke="#00E687" strokeWidth="1" className="geo-ring-1" />
                  <circle cx="90" cy="90" r="40" fill="none" stroke="#00E687" strokeWidth="1" className="geo-ring-2" />
                  <circle cx="90" cy="90" r="20" fill="none" stroke="#00E687" strokeWidth="1" className="geo-ring-3" />

                  {/* Crosshair lines */}
                  <line x1="90" y1="10" x2="90" y2="170" stroke="rgba(0,230,135,0.1)" strokeWidth="0.8" />
                  <line x1="10" y1="90" x2="170" y2="90" stroke="rgba(0,230,135,0.1)" strokeWidth="0.8" />

                  {/* Radar sweep trail (wide conic gradient approximated as a wedge) */}
                  <path
                    d="M90,90 L90,30 A60,60 0 0,1 141,60 Z"
                    fill="url(#sweepGrad)"
                    className="geo-trail"
                  />

                  {/* Rotating sweep line */}
                  <line x1="90" y1="90" x2="90" y2="10" stroke="#00E687" strokeWidth="1.5" strokeLinecap="round" className="geo-sweep" />

                  {/* Cluster nodes */}
                  <circle cx="62" cy="58" r="4" fill="#00E687" className="geo-node" />
                  <circle cx="118" cy="72" r="4" fill="#00E687" className="geo-node-2" />
                  <circle cx="75" cy="120" r="4" fill="var(--amber)" className="geo-node-3" />

                  {/* Node rings */}
                  <circle cx="62" cy="58" r="9" fill="none" stroke="#00E687" strokeWidth="1" strokeOpacity="0.3" className="geo-node" />
                  <circle cx="118" cy="72" r="9" fill="none" stroke="#00E687" strokeWidth="1" strokeOpacity="0.3" className="geo-node-2" />
                  <circle cx="75" cy="120" r="9" fill="none" stroke="var(--amber)" strokeWidth="1" strokeOpacity="0.3" className="geo-node-3" />

                  {/* Center dot */}
                  <circle cx="90" cy="90" r="3.5" fill="#00E687" opacity="0.9" />
                  <circle cx="90" cy="90" r="7" fill="none" stroke="#00E687" strokeWidth="1" strokeOpacity="0.4" />

                  <defs>
                    <radialGradient id="sweepGrad" cx="0%" cy="0%" r="100%">
                      <stop offset="0%" stopColor="#00E687" stopOpacity="0.25" />
                      <stop offset="100%" stopColor="#00E687" stopOpacity="0" />
                    </radialGradient>
                  </defs>
                </svg>
              </div>
            </div>
            <div className="bento-card-content">
              <h3>
                <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" style={{ color: 'var(--green)' }}><polygon points="3 6 9 3 15 6 21 3 21 18 15 21 9 18 3 21" /><line x1="9" y1="3" x2="9" y2="18" /><line x1="15" y1="6" x2="15" y2="21" /></svg>
                Geofenced Safety Clusters
              </h3>
              <p>Establish smart geofences around transit stops that automatically scale background location tracking and save device battery power.</p>
            </div>
          </div>
        </div>
      </section>

      {/* Telemetry Center Simulation Block */}
      <section className="telemetry-section" id="telemetry">
        <span className="section-tag">Real-Time Evaluation</span>
        <h2 className="title" style={{ textAlign: 'center' }}>Telemetry Evaluation Sandbox</h2>
        <p className="sub_title" style={{ textAlign: 'center', marginBottom: '20px' }}>Watch the background evaluation engine identify transit deviations and coordinate silent SMS warnings.</p>

        <div className="telemetry-layout">
          {/* Left: iPhone Device Mockup Shell */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '20px', alignItems: 'center' }}>
            <div className="iphone-frame">
              <div className="iphone-notch"></div>
              <div className="iphone-screen">
                {/* Status Bar */}
                <div className="phone-status-bar">
                  <span>9:41</span>
                  <div className="phone-status-icons">
                    {/* Cellular Signal Icon (iOS style 4 bars) */}
                    <svg viewBox="0 0 17 11" width="15" height="10" fill="currentColor" style={{ opacity: 0.9 }}>
                      <rect x="0" y="7.5" width="2.8" height="3" rx="0.5" />
                      <rect x="3.8" y="5" width="2.8" height="5.5" rx="0.5" />
                      <rect x="7.6" y="2.5" width="2.8" height="8" rx="0.5" />
                      <rect x="11.4" y="0" width="2.8" height="10.5" rx="0.5" />
                    </svg>
                    {/* WiFi Icon (iOS style concentric arcs) */}
                    <svg viewBox="0 0 15 11" width="14" height="10.5" fill="currentColor" style={{ opacity: 0.9 }}>
                      <circle cx="7.5" cy="9" r="1.5" />
                      <path d="M4.67 6.17 A 4 4 0 0 1 10.33 6.17" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                      <path d="M2.2 3.7 A 7.5 7.5 0 0 1 12.8 3.7" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                    </svg>
                    {/* Battery Icon (iOS style border + fill + tip) */}
                    <svg viewBox="0 0 24 11" width="20" height="9.5" fill="currentColor">
                      <rect x="0.5" y="0.5" width="19" height="10" rx="3" fill="none" stroke="currentColor" strokeWidth="1" style={{ opacity: 0.9 }} />
                      <rect x="2.5" y="2.5" width="13" height="6" rx="1.5" fill="currentColor" />
                      <rect x="20.5" y="3.5" width="1.5" height="4" rx="0.75" fill="currentColor" style={{ opacity: 0.9 }} />
                    </svg>
                  </div>
                </div>

                {/* Navigation HUD Panel */}
                <div className="phone-navigation-hud">
                  <div className="hud-destination">
                    <span className={`hud-indicator ${(selectedRoute === 'cabRide' && simIndex >= 3) || (selectedRoute === 'nightWalk' && simIndex >= 2) ? 'active' : ''}`}></span>
                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start' }}>
                      <span style={{ fontSize: '11px', fontWeight: 'bold', color: 'var(--text-bright)' }}>
                        {selectedRoute === 'nightWalk' ? 'Midnight Commute (Walk)' : 'Late-Night Transit (Cab)'}
                      </span>
                      <span style={{ fontSize: '8px', color: 'var(--text)', textTransform: 'uppercase', letterSpacing: '0.5px', marginTop: '1px' }}>
                        {activePoint ? activePoint.streetName : 'Resolving GPS...'}
                      </span>
                    </div>
                  </div>
                  <div className="hud-eta-row">
                    <div className="hud-metric">
                      <span className="hud-val">{selectedRoute === 'nightWalk' ? (simIndex >= 2 ? '--' : '8') : (simIndex >= 3 ? '--' : '14')}</span>
                      <span className="hud-lbl">min</span>
                    </div>
                    <div className="hud-divider"></div>
                    <div className="hud-metric">
                      <span className="hud-val">{selectedRoute === 'nightWalk' ? '0.6' : '3.8'}</span>
                      <span className="hud-lbl">km</span>
                    </div>
                    <div className="hud-divider"></div>
                    <div className="hud-metric">
                      <span className="hud-val" style={{ color: (selectedRoute === 'cabRide' && simIndex >= 3) || (selectedRoute === 'nightWalk' && simIndex >= 2) ? 'var(--red-hover)' : 'var(--green)' }}>
                        {selectedRoute === 'cabRide' && simIndex >= 3 ? 'DIVERTED' : (selectedRoute === 'nightWalk' && simIndex >= 2 ? 'STAGNANT' : 'SECURE')}
                      </span>
                      <span className="hud-lbl">status</span>
                    </div>
                  </div>
                </div>

                {/* Floating Map Controls Overlay */}
                <div className="map-layer-selector">
                  <button
                    className="map-control-btn"
                    onClick={() => setMapType(mapType === 'streets' ? 'satellite' : 'streets')}
                    title={mapType === 'streets' ? 'Switch to Sonar Scan' : 'Switch to Vector Grid'}
                  >
                    {mapType === 'streets' ? (
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10" /><path d="M2 12h20M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" /></svg>
                    ) : (
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polygon points="3 6 9 3 15 6 21 3 21 18 15 21 9 18 3 21" /><line x1="9" y1="3" x2="9" y2="18" /><line x1="15" y1="6" x2="15" y2="21" /></svg>
                    )}
                  </button>
                  <button className="map-control-btn" onClick={handleZoomIn} title="Zoom In">+</button>
                  <button className="map-control-btn" onClick={handleZoomOut} title="Zoom Out">-</button>
                </div>

                <div style={{ position: 'relative', width: '100%', height: '100%' }}>
                  <canvas
                    ref={canvasRef}
                    width={296}
                    height={576}
                    style={{
                      width: '100%',
                      height: '100%',
                      display: 'block',
                      background: '#050508'
                    }}
                  />
                </div>
                <div style={{
                  position: 'absolute',
                  bottom: '24px',
                  left: '12px',
                  right: '12px',
                  zIndex: 1000,
                  background: 'rgba(5, 5, 8, 0.9)',
                  backdropFilter: 'blur(8px)',
                  padding: '12px 16px',
                  borderRadius: '16px',
                  fontSize: '11px',
                  border: '1px solid var(--border)',
                  fontFamily: 'var(--font-mono)',
                  boxShadow: '0 8px 24px rgba(0,0,0,0.6)',
                  lineHeight: '1.4'
                }}>
                  <div style={{ fontWeight: 'bold', color: 'var(--red)', marginBottom: '4px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <span style={{ display: 'inline-block', width: '6px', height: '6px', background: '#E8354A', borderRadius: '50%', animation: 'pulseLog 1.2s infinite' }}></span>
                    GPS SIMULATOR FEED
                  </div>
                  <div style={{ color: 'var(--text-bright)' }}>
                    Corridor: <span>{SIMULATED_ROUTES[selectedRoute].name}</span>
                  </div>
                  <div style={{ color: 'var(--text)', fontSize: '10px', marginTop: '2.5px', display: 'flex', flexWrap: 'wrap', gap: '10px', rowGap: '2px' }}>
                    <span style={{ marginRight: '8px' }}>Acc: <span style={{ color: activePoint?.accuracyMeters > 10 ? 'var(--red-hover)' : 'var(--green)' }}>±{activePoint?.accuracyMeters.toFixed(1)}m</span></span>
                    <span style={{ marginRight: '8px' }}>Alt: <span style={{ color: 'var(--text-bright)' }}>{activePoint?.altitude}m</span></span>
                    <span>Bearing: <span style={{ color: 'var(--text-bright)' }}>{activePoint?.bearing}°</span></span>
                  </div>
                  <div style={{ color: 'var(--muted)', fontSize: '9px', marginTop: '3px' }}>
                    Progress: <span>{simIndex + 1} / {SIMULATED_ROUTES[selectedRoute].path.length} ticks</span>
                  </div>
                </div>
              </div>
              <div className="iphone-home-bar"></div>
            </div>

            {/* Route Toggles */}
            <div style={{ display: 'flex', gap: '12px', width: '100%', maxWidth: '320px' }}>
              <button
                onClick={() => startSimulation('nightWalk')}
                className="btn-secondary"
                style={{ flex: 1, fontSize: '12px', padding: '10px 4px', background: selectedRoute === 'nightWalk' ? 'var(--red-glow)' : '', borderColor: selectedRoute === 'nightWalk' ? 'var(--red)' : '' }}
                disabled={isSimulating}
              >
                Midnight Commute
              </button>
              <button
                onClick={() => startSimulation('cabRide')}
                className="btn-secondary"
                style={{ flex: 1, fontSize: '12px', padding: '10px 4px', background: selectedRoute === 'cabRide' ? 'var(--red-glow)' : '', borderColor: selectedRoute === 'cabRide' ? 'var(--red)' : '' }}
                disabled={isSimulating}
              >
                Cab Deviation
              </button>
            </div>
          </div>

          {/* Right: Vercel-Style Live Console */}
          <div className="console-panel">
            <div>
              <div className="console-header">
                <div className="console-title">
                  <span className={`console-status-dot ${isSimulating || duressTriggered ? 'active' : ''}`}></span>
                  TELEMETRY_EVALUATOR_SERVICE
                </div>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <button
                    onClick={() => setViewRawJson(!viewRawJson)}
                    className="btn-secondary"
                    style={{ padding: '4px 10px', fontSize: '11px', fontFamily: 'var(--font-mono)' }}
                  >
                    {viewRawJson ? "VIEW LOG STREAM" : "VIEW RAW JSON"}
                  </button>
                  <span style={{ fontSize: '10px', background: isSimulating ? 'var(--red-glow)' : 'rgba(255,255,255,0.05)', color: isSimulating ? 'var(--red-hover)' : 'var(--text)', padding: '4px 8px', borderRadius: '4px', border: '1px solid var(--border)', fontFamily: 'var(--font-mono)' }}>
                    {isSimulating ? "SIMULATING" : "IDLE"}
                  </span>
                </div>
              </div>

              {viewRawJson ? (
                <div style={{ background: '#09090e', border: '1px solid #1c1c2a', borderRadius: '12px', padding: '16px', minHeight: '360px', overflowY: 'auto' }}>
                  <pre style={{ margin: 0, fontFamily: 'var(--font-mono)', fontSize: '11px', color: '#a3a3c2', whiteSpace: 'pre-wrap', lineHeight: '1.6' }}>
                    {JSON.stringify({
                      packetId: `pkt_${1781190158 + simIndex}`,
                      clientId: "saferoam-client-android",
                      timestamp: Date.now(),
                      route: selectedRoute,
                      telemetry: {
                        latitude: activePoint?.coords[0],
                        longitude: activePoint?.coords[1],
                        bearing: activePoint?.bearing,
                        speedKmh: activePoint?.speedKmh,
                        accuracyMeters: activePoint?.accuracyMeters,
                        altitudeMeters: activePoint?.altitude,
                        satellitesInView: activePoint?.satellites,
                        addressLabel: activePoint?.streetName
                      },
                      deviceStatus: {
                        batteryPct: activePoint?.batteryLevel,
                        batteryStatus: "discharging",
                        networkType: activePoint?.satellites > 10 ? "5G" : "LTE",
                        signalStrengthDbm: activePoint?.satellites > 10 ? -78 : -92,
                        screenState: "locked_background"
                      },
                      sensors: {
                        accelerometer: {
                          x: activePoint?.accelerometer[0],
                          y: activePoint?.accelerometer[1],
                          z: activePoint?.accelerometer[2],
                          unit: "m/s2"
                        },
                        gyroscope: {
                          alpha: activePoint?.gyroscope[0],
                          beta: activePoint?.gyroscope[1],
                          gamma: activePoint?.gyroscope[2],
                          unit: "rad/s"
                        },
                        microphoneAmbientDb: activePoint?.ambientDb
                      },
                      evaluation: {
                        isStatic: selectedRoute === 'nightWalk' && simIndex >= 2,
                        isOffRoute: selectedRoute === 'cabRide' && simIndex >= 3,
                        duressActive: duressTriggered,
                        currentLevel: simIndex >= 3 ? 3 : (simIndex >= 2 ? 1 : 0),
                        actionTaken: simIndex >= 3
                          ? "STREAMING_AUDIO_RECORDINGS"
                          : (simIndex >= 2
                            ? "SMS_GUARDIAN_COORDINATES"
                            : (duressTriggered ? "SILENT_DURESS_BACKLOG_AWS" : "HEARTBEAT_POLLING"))
                      }
                    }, null, 2)}
                  </pre>
                </div>
              ) : (
                <div className="console-stream">
                  {simulationLogs.length === 0 ? (
                    <div style={{ color: 'var(--muted)', fontStyle: 'italic', padding: '10px', fontFamily: 'var(--font-mono)', fontSize: '12px' }}>
                      &gt; Press a route button below the simulator to inject live GPS stream...
                    </div>
                  ) : (
                    simulationLogs.map((log, index) => {
                      const cls = classifyLog(log);
                      return (
                        <div
                          key={index}
                          className={`console-line ${cls}`}
                          style={{ animationDelay: `${index * 0.05}s` }}
                        >
                          <span className="console-tag">›</span>
                          <span>{log}</span>
                        </div>
                      );
                    })
                  )}
                </div>
              )}
            </div>

            <div className="console-footer">
              <span className="console-meta">Evaluator Engine: JVM Spring-Core v1.4.2 · FCM Push Gateway · PostgreSQL</span>
              <button
                onClick={() => startSimulation(selectedRoute)}
                className="console-reset-btn"
              >
                [ RESET SANDBOX ]
              </button>
            </div>
          </div>
        </div>

        {/* Tech Stack Badge Strip */}
        <div className="tech-stack-strip" style={{ marginTop: '32px' }}>
          <span className="tech-stack-label">Powered by</span>
          <span className="tech-badge">Android SDK 34</span>
          <span className="tech-badge">Spring Boot 3</span>
          <span className="tech-badge">Firebase FCM</span>
          <span className="tech-badge">PostgreSQL 16</span>
          <span className="tech-badge">AES-256 GCM</span>
          <span className="tech-badge">WebSocket</span>
          <span className="tech-badge">AWS S3</span>
        </div>
      </section>

      {/* Escalation Waterfall Timeline */}
      <section className="waterfall-section" id="escalation">
        <span className="section-tag">Sequence Flow</span>
        <h2 className="title" style={{ textAlign: 'center' }}>Emergency Escalation Waterfall</h2>
        <p className="sub_title" style={{ textAlign: 'center', marginBottom: '40px' }}>Cascading priority warnings designed to contact the right group at the right time.</p>

        <div className="waterfall-flow">
          <div className="waterfall-step l1-step">
            <div className="waterfall-step-num">01</div>
            <div className="step-level l1">Level 1 — Haptics Check</div>
            <div className="step-info">
              <h3>Immediate Device Query</h3>
              <p>Silent haptic vibration locks the user's phone. Failure to verify safety status within the timeout window triggers guardian dispatch automatically.</p>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '6px' }}>
              <div className="step-time">0s – 60s</div>
              <div className="step-response-chip">≤ 2ms response</div>
            </div>
          </div>

          <div className="waterfall-step l2-step">
            <div className="waterfall-step-num">02</div>
            <div className="step-level l2">Level 2 — Guardian Alert</div>
            <div className="step-info">
              <h3>SMS Coordinates Cascade</h3>
              <p>Live coordinates, speed metrics, and active path history are dispatched automatically to Tier 1 emergency contacts via encrypted SMS gateway.</p>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '6px' }}>
              <div className="step-time">60s – 3m</div>
              <div className="step-response-chip">SMS + FCM push</div>
            </div>
          </div>

          <div className="waterfall-step l3-step">
            <div className="waterfall-step-num">03</div>
            <div className="step-level l3">Level 3 — Media Logging</div>
            <div className="step-info">
              <h3>Blackbox Journal Transfer</h3>
              <p>Device microphone activates silently. Encrypted voice packets and environmental audio are forwarded to AWS security clusters in real-time.</p>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '6px' }}>
              <div className="step-time">3m – 5m</div>
              <div className="step-response-chip">AES-256 stream</div>
            </div>
          </div>

          <div className="waterfall-step l4-step">
            <div className="waterfall-step-num">04</div>
            <div className="step-level l4">Level 4 — First Responder</div>
            <div className="step-info">
              <h3>Emergency Dispatch Integration</h3>
              <p>Verified trajectory records, encryption credentials, and telemetry packets are delivered with cryptographic signatures directly to emergency relay systems.</p>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '6px' }}>
              <div className="step-time">5m+</div>
              <div className="step-response-chip">Priority dispatch</div>
            </div>
          </div>
        </div>
      </section>

      {/* Social Proof Stats Section */}
      <section className="stats-section">
        <span className="section-tag">By the Numbers</span>
        <h2 className="title" style={{ textAlign: 'center' }}>Safety That Scales</h2>
        <p className="sub_title" style={{ textAlign: 'center', marginBottom: '0' }}>Real-world performance metrics from active SafeRoam deployments across India and Southeast Asia.</p>
        <div className="stats-grid">
          <div className="stat-card red-accent">
            <span className="stat-number red">14,200+</span>
            <span className="stat-label">Journeys Protected</span>
            <span className="stat-sub">since v1.0 launch</span>
          </div>
          <div className="stat-card green-accent">
            <span className="stat-number green">99.7%</span>
            <span className="stat-label">Alert Uptime SLA</span>
            <span className="stat-sub">over last 12 months</span>
          </div>
          <div className="stat-card teal-accent">
            <span className="stat-number teal">&lt; 3ms</span>
            <span className="stat-label">Avg Alert Latency</span>
            <span className="stat-sub">FCM delivery p99</span>
          </div>
          <div className="stat-card amber-accent">
            <span className="stat-number amber">0</span>
            <span className="stat-label">Server-Side Logs</span>
            <span className="stat-sub">zero-knowledge by design</span>
          </div>
        </div>
      </section>

      {/* Developer Code Sandbox Panel */}
      <section className="code-sandbox-section" id="codebase">
        <span className="section-tag">Open Architecture</span>
        <h2 className="title" style={{ textAlign: 'center' }}>Fully Auditable Architectures</h2>
        <p className="sub_title" style={{ textAlign: 'center', marginBottom: '40px' }}>We write open-source code so security parameters can be audited by any engineer.</p>

        <div className="code-sandbox-panel">
          <div className="code-tabs">
            <button
              className={`code-tab-btn ${activeCodeTab === 'kotlin' ? 'active' : ''}`}
              onClick={() => setActiveCodeTab('kotlin')}
            >
              TrackingService.kt (Android Client)
            </button>
            <button
              className={`code-tab-btn ${activeCodeTab === 'java' ? 'active' : ''}`}
              onClick={() => setActiveCodeTab('java')}
            >
              AnomalyEvaluator.java (Backend Engine)
            </button>
          </div>

          <div className="code-editor-header">
            <div className="code-dot"></div>
            <div className="code-dot"></div>
            <div className="code-dot"></div>
            <span style={{ fontSize: '11px', color: 'var(--muted)', marginLeft: '12px', fontFamily: 'var(--font-mono)' }}>
              {activeCodeTab === 'kotlin' ? 'safe-roam-android / src / main / java / TrackingService.kt' : 'safe-roam-anomaly / src / main / java / AnomalyEvaluator.java'}
            </span>
          </div>

          {activeCodeTab === 'kotlin' ? (
            <div className="code-pre-wrapper">
              <div className="code-line">
                <span className="line-number">1</span>
                <span className="line-content"><span className="k-keyword">class</span> <span className="k-name">TrackingService</span> : <span className="k-type">LifecycleService</span>() &#123;</span>
              </div>
              <div className="code-line">
                <span className="line-number">2</span>
                <span className="line-content">{"    "}<span className="k-keyword">private val</span> locationCallback = <span className="k-keyword">object</span> : <span className="k-type">LocationCallback</span>() &#123;</span>
              </div>
              <div className="code-line">
                <span className="line-number">3</span>
                <span className="line-content">{"        "}<span className="k-keyword">override fun</span> <span className="k-name">onLocationResult</span>(result: <span className="k-type">LocationResult</span>) &#123;</span>
              </div>
              <div className="code-line">
                <span className="line-number">4</span>
                <span className="line-content">{"            "}result.lastLocation?.let &#123; loc -&gt;</span>
              </div>
              <div className="code-line">
                <span className="line-number">5</span>
                <span className="line-content">{"                "}<span className="k-keyword">val</span> packet = <span className="k-type">TelemetryPacket</span>(</span>
              </div>
              <div className="code-line">
                <span className="line-number">6</span>
                <span className="line-content">{"                    "}lat = loc.latitude,</span>
              </div>
              <div className="code-line">
                <span className="line-number">7</span>
                <span className="line-content">{"                    "}lng = loc.longitude,</span>
              </div>
              <div className="code-line">
                <span className="line-number">8</span>
                <span className="line-content">{"                    "}speed = loc.speedKmh,</span>
              </div>
              <div className="code-line">
                <span className="line-number">9</span>
                <span className="line-content">{"                    "}timestamp = <span className="k-type">System</span>.currentTimeMillis()</span>
              </div>
              <div className="code-line">
                <span className="line-number">10</span>
                <span className="line-content">{"                "})</span>
              </div>
              <div className="code-line">
                <span className="line-number">11</span>
                <span className="line-content">{"                "}<span className="k-name">sendTelemetryToBackend</span>(packet)</span>
              </div>
              <div className="code-line">
                <span className="line-number">12</span>
                <span className="line-content">{"            "}&#125;</span>
              </div>
              <div className="code-line">
                <span className="line-number">13</span>
                <span className="line-content">{"        "}&#125;</span>
              </div>
              <div className="code-line">
                <span className="line-number">14</span>
                <span className="line-content">{"    "}&#125;</span>
              </div>
              <div className="code-line">
                <span className="line-number">15</span>
                <span className="line-content">{"    "}</span>
              </div>
              <div className="code-line">
                <span className="line-number">16</span>
                <span className="line-content">{"    "}<span className="k-keyword">override fun</span> <span className="k-name">onStartCommand</span>(intent: <span className="k-type">Intent</span>?, flags: <span className="k-type">Int</span>, startId: <span className="k-type">Int</span>): <span className="k-type">Int</span> &#123;</span>
              </div>
              <div className="code-line">
                <span className="line-number">17</span>
                <span className="line-content">{"        "}<span className="k-name">startForegroundNotification</span>()</span>
              </div>
              <div className="code-line">
                <span className="line-number">18</span>
                <span className="line-content">{"        "}<span className="k-name">requestBackgroundLocationUpdates</span>(locationCallback)</span>
              </div>
              <div className="code-line">
                <span className="line-number">19</span>
                <span className="line-content">{"        "}<span className="k-keyword">return</span> <span className="k-type">START_STICKY</span></span>
              </div>
              <div className="code-line">
                <span className="line-number">20</span>
                <span className="line-content">{"    "}&#125;</span>
              </div>
              <div className="code-line">
                <span className="line-number">21</span>
                <span className="line-content">&#125;</span>
              </div>
            </div>
          ) : (
            <div className="code-pre-wrapper">
              <div className="code-line">
                <span className="line-number">1</span>
                <span className="line-content"><span className="k-annotation">@Service</span></span>
              </div>
              <div className="code-line">
                <span className="line-number">2</span>
                <span className="line-content"><span className="k-keyword">public class</span> <span className="k-name">AnomalyEvaluator</span> &#123;</span>
              </div>
              <div className="code-line">
                <span className="line-number">3</span>
                <span className="line-content">{"    "}<span className="k-keyword">public</span> <span className="k-type">TravelState</span> <span className="k-name">evaluateJourney</span>(<span className="k-type">List</span>&lt;<span className="k-type">Ping</span>&gt; pings) &#123;</span>
              </div>
              <div className="code-line">
                <span className="line-number">4</span>
                <span className="line-content">{"        "}<span className="k-keyword">if</span> (pings.isEmpty()) <span className="k-keyword">return</span> <span className="k-type">TravelState</span>.NORMAL;</span>
              </div>
              <div className="code-line">
                <span className="line-number">5</span>
                <span className="line-content">{"        "}</span>
              </div>
              <div className="code-line">
                <span className="line-number">6</span>
                <span className="line-content">{"        "}<span className="k-type">Ping</span> latest = pings.get(pings.size() - 1);</span>
              </div>
              <div className="code-line">
                <span className="line-number">7</span>
                <span className="line-content">{"        "}<span className="k-keyword">long</span> staticDuration = latest.getStaticDurationSeconds();</span>
              </div>
              <div className="code-line">
                <span className="line-number">8</span>
                <span className="line-content">{"        "}</span>
              </div>
              <div className="code-line">
                <span className="line-number">9</span>
                <span className="line-content">{"        "}<span className="k-comment">// Trigger stale anomaly state</span></span>
              </div>
              <div className="code-line">
                <span className="line-number">10</span>
                <span className="line-content">{"        "}<span className="k-keyword">if</span> (latest.getSpeed() &lt; <span className="k-number">1.2</span> && staticDuration &gt; <span className="k-number">180</span>) &#123;</span>
              </div>
              <div className="code-line">
                <span className="line-number">11</span>
                <span className="line-content">{"            "}<span className="k-keyword">return</span> <span className="k-type">TravelState</span>.STAGNANT_ANOMALY;</span>
              </div>
              <div className="code-line">
                <span className="line-number">12</span>
                <span className="line-content">{"        "}&#125;</span>
              </div>
              <div className="code-line">
                <span className="line-number">13</span>
                <span className="line-content">{"        "}</span>
              </div>
              <div className="code-line">
                <span className="line-number">14</span>
                <span className="line-content">{"        "}<span className="k-comment">// Trigger route deviation state</span></span>
              </div>
              <div className="code-line">
                <span className="line-number">15</span>
                <span className="line-content">{"        "}<span className="k-keyword">if</span> (<span className="k-type">RoutePredictor</span>.isOffTrack(latest.getCoordinates())) &#123;</span>
              </div>
              <div className="code-line">
                <span className="line-number">16</span>
                <span className="line-content">{"            "}<span className="k-keyword">return</span> <span className="k-type">TravelState</span>.DEVIATION_ANOMALY;</span>
              </div>
              <div className="code-line">
                <span className="line-number">17</span>
                <span className="line-content">{"        "}&#125;</span>
              </div>
              <div className="code-line">
                <span className="line-number">18</span>
                <span className="line-content">{"        "}</span>
              </div>
              <div className="code-line">
                <span className="line-number">19</span>
                <span className="line-content">{"        "}<span className="k-keyword">return</span> <span className="k-type">TravelState</span>.NORMAL;</span>
              </div>
              <div className="code-line">
                <span className="line-number">20</span>
                <span className="line-content">{"    "}&#125;</span>
              </div>
              <div className="code-line">
                <span className="line-number">21</span>
                <span className="line-content">&#125;</span>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Target Segments / Interactive Tabs */}
      <section className="tabs-section">
        <span className="section-tag">Tailored Integration</span>
        <h2 className="title" style={{ textAlign: 'center' }}>Engineered for Any Journey</h2>
        <p className="sub_title" style={{ textAlign: 'center', marginBottom: '20px' }}>Select an environment below to see how SafeRoam patterns adjust.</p>

        <div className="tab-nav">
          <button
            className={`tab-btn ${activeTab === 'commuter' ? 'active' : ''}`}
            onClick={() => setActiveTab('commuter')}
          >
            Night Commuters
          </button>
          <button
            className={`tab-btn ${activeTab === 'social' ? 'active' : ''}`}
            onClick={() => setActiveTab('social')}
          >
            Social Dating Egress
          </button>
          <button
            className={`tab-btn ${activeTab === 'enterprise' ? 'active' : ''}`}
            onClick={() => setActiveTab('enterprise')}
          >
            Campus & Enterprises
          </button>
        </div>

        <div className="tab-grid">
          <div className="tab-text">
            {activeTab === 'commuter' && (
              <div>
                <h3>Solo Commute Protection</h3>
                <p>Designed for late-shift workers and transit riders. SafeRoam traces subway lines and vehicular corridors, notifying contacts automatically if transit drops offline or stops in unmapped coordinates.</p>
                <div className="tab-list">
                  <div className="tab-list-item">
                    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="3"><polyline points="20 6 9 17 4 12" /></svg>
                    Cellular geofenced train corridors
                  </div>
                  <div className="tab-list-item">
                    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="3"><polyline points="20 6 9 17 4 12" /></svg>
                    Battery-optimized background listeners
                  </div>
                  <div className="tab-list-item">
                    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="3"><polyline points="20 6 9 17 4 12" /></svg>
                    Automatic Uber/Lyft GPS alignment
                  </div>
                </div>
              </div>
            )}
            {activeTab === 'social' && (
              <div>
                <h3>Discreet Social Escapes</h3>
                <p>Meeting new people? Configure silent countdown timers. If you fail to verify safety prompts, your priority list is notified without alarming the people sitting next to you.</p>
                <div className="tab-list">
                  <div className="tab-list-item">
                    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="3"><polyline points="20 6 9 17 4 12" /></svg>
                    Interactive decoy ringtones
                  </div>
                  <div className="tab-list-item">
                    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="3"><polyline points="20 6 9 17 4 12" /></svg>
                    Custom dead-man vibration switches
                  </div>
                  <div className="tab-list-item">
                    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="3"><polyline points="20 6 9 17 4 12" /></svg>
                    Encrypted local evidence snapshot logs
                  </div>
                </div>
              </div>
            )}
            {activeTab === 'enterprise' && (
              <div>
                <h3>Enterprise Guardian Hubs</h3>
                <p>Deploy localized safety networks for university campuses or distributed logistics employees. SafeRoam links device telemetry directly with security console centers.</p>
                <div className="tab-list">
                  <div className="tab-list-item">
                    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="3"><polyline points="20 6 9 17 4 12" /></svg>
                    Corporate emergency console sync
                  </div>
                  <div className="tab-list-item">
                    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="3"><polyline points="20 6 9 17 4 12" /></svg>
                    Geofenced campus safety corridors
                  </div>
                  <div className="tab-list-item">
                    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="3"><polyline points="20 6 9 17 4 12" /></svg>
                    Instant safety relay dispatch
                  </div>
                </div>
              </div>
            )}
          </div>
          <div className="tab-visual-wrapper">
            <div className="code-sandbox-panel" style={{ marginTop: 0 }}>
              <div className="code-editor-header">
                <div className="code-dot"></div>
                <div className="code-dot"></div>
                <div className="code-dot"></div>
                <span style={{ fontSize: '11px', color: 'var(--muted)', marginLeft: '12px', fontFamily: 'var(--font-mono)' }}>
                  {activeTab === 'commuter' ? 'commuter_policy.json' : activeTab === 'social' ? 'social_escape.json' : 'enterprise_policy.json'}
                </span>
              </div>

              {activeTab === 'commuter' && (
                <div className="code-pre-wrapper">
                  <div className="code-line">
                    <span className="line-number">1</span>
                    <span className="line-content">&#123;</span>
                  </div>
                  <div className="code-line">
                    <span className="line-number">2</span>
                    <span className="line-content">{"  "}<span className="k-keyword">"profile"</span>: <span className="k-string">"Night Commuter"</span>,</span>
                  </div>
                  <div className="code-line">
                    <span className="line-number">3</span>
                    <span className="line-content">{"  "}<span className="k-keyword">"tracking"</span>: &#123;</span>
                  </div>
                  <div className="code-line">
                    <span className="line-number">4</span>
                    <span className="line-content">{"    "}<span className="k-keyword">"interval_ms"</span>: <span className="k-number">30000</span>,</span>
                  </div>
                  <div className="code-line">
                    <span className="line-number">5</span>
                    <span className="line-content">{"    "}<span className="k-keyword">"corridor_check"</span>: <span className="k-keyword">true</span>,</span>
                  </div>
                  <div className="code-line">
                    <span className="line-number">6</span>
                    <span className="line-content">{"    "}<span className="k-keyword">"fallback_network"</span>: <span className="k-string">"SMS_GATEWAY"</span></span>
                  </div>
                  <div className="code-line">
                    <span className="line-number">7</span>
                    <span className="line-content">{"  "}&#125;,</span>
                  </div>
                  <div className="code-line">
                    <span className="line-number">8</span>
                    <span className="line-content">{"  "}<span className="k-keyword">"anomaly_detection"</span>: &#123;</span>
                  </div>
                  <div className="code-line">
                    <span className="line-number">9</span>
                    <span className="line-content">{"    "}<span className="k-keyword">"max_stagnant_seconds"</span>: <span className="k-number">300</span>,</span>
                  </div>
                  <div className="code-line">
                    <span className="line-number">10</span>
                    <span className="line-content">{"    "}<span className="k-keyword">"max_deviation_meters"</span>: <span className="k-number">150</span></span>
                  </div>
                  <div className="code-line">
                    <span className="line-number">11</span>
                    <span className="line-content">{"  "}&#125;</span>
                  </div>
                  <div className="code-line">
                    <span className="line-number">12</span>
                    <span className="line-content">&#125;</span>
                  </div>
                </div>
              )}

              {activeTab === 'social' && (
                <div className="code-pre-wrapper">
                  <div className="code-line">
                    <span className="line-number">1</span>
                    <span className="line-content">&#123;</span>
                  </div>
                  <div className="code-line">
                    <span className="line-number">2</span>
                    <span className="line-content">{"  "}<span className="k-keyword">"profile"</span>: <span className="k-string">"Social Escape"</span>,</span>
                  </div>
                  <div className="code-line">
                    <span className="line-number">3</span>
                    <span className="line-content">{"  "}<span className="k-keyword">"timers"</span>: &#123;</span>
                  </div>
                  <div className="code-line">
                    <span className="line-number">4</span>
                    <span className="line-content">{"    "}<span className="k-keyword">"dead_man_switch_seconds"</span>: <span className="k-number">900</span>,</span>
                  </div>
                  <div className="code-line">
                    <span className="line-number">5</span>
                    <span className="line-content">{"    "}<span className="k-keyword">"silent_vibration_check"</span>: <span className="k-keyword">true</span></span>
                  </div>
                  <div className="code-line">
                    <span className="line-number">6</span>
                    <span className="line-content">{"  "}&#125;,</span>
                  </div>
                  <div className="code-line">
                    <span className="line-number">7</span>
                    <span className="line-content">{"  "}<span className="k-keyword">"egress_triggers"</span>: &#123;</span>
                  </div>
                  <div className="code-line">
                    <span className="line-number">8</span>
                    <span className="line-content">{"    "}<span className="k-keyword">"trigger_decoy_call"</span>: <span className="k-keyword">true</span>,</span>
                  </div>
                  <div className="code-line">
                    <span className="line-number">9</span>
                    <span className="line-content">{"    "}<span className="k-keyword">"decoy_caller_name"</span>: <span className="k-string">"Mom"</span>,</span>
                  </div>
                  <div className="code-line">
                    <span className="line-number">10</span>
                    <span className="line-content">{"    "}<span className="k-keyword">"ambient_audio_record"</span>: <span className="k-keyword">true</span></span>
                  </div>
                  <div className="code-line">
                    <span className="line-number">11</span>
                    <span className="line-content">{"  "}&#125;</span>
                  </div>
                  <div className="code-line">
                    <span className="line-number">12</span>
                    <span className="line-content">&#125;</span>
                  </div>
                </div>
              )}

              {activeTab === 'enterprise' && (
                <div className="code-pre-wrapper">
                  <div className="code-line">
                    <span className="line-number">1</span>
                    <span className="line-content">&#123;</span>
                  </div>
                  <div className="code-line">
                    <span className="line-number">2</span>
                    <span className="line-content">{"  "}<span className="k-keyword">"profile"</span>: <span className="k-string">"Enterprise Guardian"</span>,</span>
                  </div>
                  <div className="code-line">
                    <span className="line-number">3</span>
                    <span className="line-content">{"  "}<span className="k-keyword">"integration"</span>: &#123;</span>
                  </div>
                  <div className="code-line">
                    <span className="line-number">4</span>
                    <span className="line-content">{"    "}<span className="k-keyword">"api_endpoint"</span>: <span className="k-string">"https://safety.enterprise.com/v1"</span>,</span>
                  </div>
                  <div className="code-line">
                    <span className="line-number">5</span>
                    <span className="line-content">{"    "}<span className="k-keyword">"corporate_id"</span>: <span className="k-string">"ENT-9941"</span>,</span>
                  </div>
                  <div className="code-line">
                    <span className="line-number">6</span>
                    <span className="line-content">{"    "}<span className="k-keyword">"secure_channel"</span>: <span className="k-string">"mTLS"</span></span>
                  </div>
                  <div className="code-line">
                    <span className="line-number">7</span>
                    <span className="line-content">{"  "}&#125;,</span>
                  </div>
                  <div className="code-line">
                    <span className="line-number">8</span>
                    <span className="line-content">{"  "}<span className="k-keyword">"geofences"</span>: &#123;</span>
                  </div>
                  <div className="code-line">
                    <span className="line-number">9</span>
                    <span className="line-content">{"    "}<span className="k-keyword">"campus_bounds_only"</span>: <span className="k-keyword">true</span>,</span>
                  </div>
                  <div className="code-line">
                    <span className="line-number">10</span>
                    <span className="line-content">{"    "}<span className="k-keyword">"auto_security_dispatch"</span>: <span className="k-keyword">true</span></span>
                  </div>
                  <div className="code-line">
                    <span className="line-number">11</span>
                    <span className="line-content">{"  "}&#125;</span>
                  </div>
                  <div className="code-line">
                    <span className="line-number">12</span>
                    <span className="line-content">&#125;</span>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* GitHub Repositories Grid Section */}
      <section className="repos-section" id="github-links">
        <span className="section-tag">Code Checkouts</span>
        <h2 className="title" style={{ textAlign: 'center' }}>Explore SafeRoam Repositories</h2>
        <p className="sub_title" style={{ textAlign: 'center', marginBottom: '40px' }}>Directly checkout or audit our source code libraries on GitHub.</p>

        <div className="repos-grid">
          <div className="repo-card">
            <div>
              <div className="repo-header">
                <div className="repo-icon-box">
                  <svg style={{ width: '28px', height: '28px', fill: 'currentColor' }} viewBox="0 0 24 24">
                    <path d="M12 0c-6.626 0-12 5.373-12 12 0 5.302 3.438 9.8 8.207 11.387.599.111.793-.261.793-.577v-2.234c-3.338.726-4.033-1.416-4.033-1.416-.546-1.387-1.333-1.756-1.333-1.756-1.089-.745.083-.729.083-.729 1.205.084 1.839 1.237 1.839 1.237 1.07 1.834 2.807 1.304 3.492.997.107-.775.418-1.305.762-1.604-2.665-.305-5.467-1.334-5.467-5.931 0-1.311.469-2.381 1.236-3.221-.124-.303-.535-1.524.117-3.176 0 0 1.008-.322 3.301 1.23.957-.266 1.983-.399 3.003-.404 1.02.005 2.047.138 3.006.404 2.291-1.552 3.297-1.23 3.297-1.23.653 1.653.242 2.874.118 3.176.77.84 1.235 1.911 1.235 3.221 0 4.609-2.807 5.624-5.479 5.921.43.372.823 1.102.823 2.222v3.293c0 .319.192.694.801.576 4.765-1.589 8.199-6.086 8.199-11.386 0-6.627-5.373-12-12-12z" />
                  </svg>
                </div>
                <div>
                  <h3 style={{ margin: 0 }}>safe-roam-android</h3>
                  <span style={{ fontSize: '11px', color: 'var(--muted)', fontFamily: 'var(--font-mono)' }}>Target: Client App</span>
                </div>
              </div>
              <p>The client-side native Android tracking app. Manages cellular triangulation logs, shake sensor listener registers, and local AES key file storage.</p>
              <div className="repo-tags">
                <span className="repo-tag">Android SDK 34</span>
                <span className="repo-tag">Java/Kotlin</span>
                <span className="repo-tag">SQLite Shield</span>
              </div>
            </div>
            <a href="http://github.com/vicky-zen/safe-roam-android" target="_blank" rel="noopener noreferrer" className="btn-primary" style={{ textAlign: 'center', display: 'block' }}>
              Browse Android Codebase
            </a>
          </div>

          <div className="repo-card">
            <div>
              <div className="repo-header">
                <div className="repo-icon-box">
                  <svg style={{ width: '28px', height: '28px', fill: 'currentColor' }} viewBox="0 0 24 24">
                    <path d="M12 0c-6.626 0-12 5.373-12 12 0 5.302 3.438 9.8 8.207 11.387.599.111.793-.261.793-.577v-2.234c-3.338.726-4.033-1.416-4.033-1.416-.546-1.387-1.333-1.756-1.333-1.756-1.089-.745.083-.729.083-.729 1.205.084 1.839 1.237 1.839 1.237 1.07 1.834 2.807 1.304 3.492.997.107-.775.418-1.305.762-1.604-2.665-.305-5.467-1.334-5.467-5.931 0-1.311.469-2.381 1.236-3.221-.124-.303-.535-1.524.117-3.176 0 0 1.008-.322 3.301 1.23.957-.266 1.983-.399 3.003-.404 1.02.005 2.047.138 3.006.404 2.291-1.552 3.297-1.23 3.297-1.23.653 1.653.242 2.874.118 3.176.77.84 1.235 1.911 1.235 3.221 0 4.609-2.807 5.624-5.479 5.921.43.372.823 1.102.823 2.222v3.293c0 .319.192.694.801.576 4.765-1.589 8.199-6.086 8.199-11.386 0-6.627-5.373-12-12-12z" />
                  </svg>
                </div>
                <div>
                  <h3 style={{ margin: 0 }}>safe-roam-anomaly</h3>
                  <span style={{ fontSize: '11px', color: 'var(--muted)', fontFamily: 'var(--font-mono)' }}>Target: Backend Service</span>
                </div>
              </div>
              <p>The routing microservice. Leverages Spring Boot queues to evaluate GPS delays, route deviations, and forward FCM notification packages.</p>
              <div className="repo-tags">
                <span className="repo-tag">Java 21 LTS</span>
                <span className="repo-tag">Spring Boot</span>
                <span className="repo-tag">PostgreSQL Queue</span>
              </div>
            </div>
            <a href="https://github.com/vicky-zen/safe-roam-anomaly" target="_blank" rel="noopener noreferrer" className="btn-secondary" style={{ textAlign: 'center', display: 'block' }}>
              Browse Backend Codebase
            </a>
          </div>
        </div>
      </section>

      {/* Accordion FAQ Block */}
      <section className="faq-section" id="faq">
        <span className="section-tag">Risk Reversals</span>
        <h2 className="title" style={{ textAlign: 'center' }}>Frequently Asked Questions</h2>
        <p className="sub_title" style={{ textAlign: 'center', marginBottom: '20px' }}>Got questions about how SafeRoam monitors journeys passively?</p>

        <div className="faq-flow">
          <div className="faq-card">
            <button className={`faq-trigger ${activeFaq === 0 ? 'active' : ''}`} onClick={() => setActiveFaq(activeFaq === 0 ? null : 0)}>
              <span>Does background polling drain my phone battery?</span>
              <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.5"><line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" /></svg>
            </button>
            <div className="faq-content" style={{ maxHeight: activeFaq === 0 ? '200px' : '0' }}>
              <div className="faq-inner">
                No. SafeRoam uses cellular cell-tower triangulation and low-power accelerometer sensors for basic corridors. It shifts to high-accuracy GPS polling only when anomalous stagnation thresholds are crossed, keeping typical battery overhead under 2% per hour.
              </div>
            </div>
          </div>

          <div className="faq-card">
            <button className={`faq-trigger ${activeFaq === 1 ? 'active' : ''}`} onClick={() => setActiveFaq(activeFaq === 1 ? null : 1)}>
              <span>Who owns my tracking history and audio logs?</span>
              <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.5"><line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" /></svg>
            </button>
            <div className="faq-content" style={{ maxHeight: activeFaq === 1 ? '200px' : '0' }}>
              <div className="faq-inner">
                You do. All logs and audio captures are encrypted locally using keys stored in your device's Hardware Security Module (HSM). No unencrypted tracking packets are ever sent to SafeRoam servers, preventing any form of server-side surveillance or stalkerware access.
              </div>
            </div>
          </div>

          <div className="faq-card">
            <button className={`faq-trigger ${activeFaq === 2 ? 'active' : ''}`} onClick={() => setActiveFaq(activeFaq === 2 ? null : 2)}>
              <span>How does the silent Duress PIN function protect me?</span>
              <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.5"><line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" /></svg>
            </button>
            <div className="faq-content" style={{ maxHeight: activeFaq === 2 ? '200px' : '0' }}>
              <div className="faq-inner">
                If forced to mark a trip safe under coercion, entering your pre-configured Duress PIN (e.g. "9999") shows a normal "Session Closed" dashboard to anyone watching, but instantly flags your contacts and starts streaming audio packets in the background without any visible indication.
              </div>
            </div>
          </div>

          <div className="faq-card">
            <button className={`faq-trigger ${activeFaq === 3 ? 'active' : ''}`} onClick={() => setActiveFaq(activeFaq === 3 ? null : 3)}>
              <span>Does SafeRoam work without an internet connection?</span>
              <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.5"><line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" /></svg>
            </button>
            <div className="faq-content" style={{ maxHeight: activeFaq === 3 ? '200px' : '0' }}>
              <div className="faq-inner">
                Partially. SafeRoam continues to log trajectory data and sensor readings locally even without internet. Once connectivity is restored, any pending telemetry packages and escalation events are dispatched in order. For SMS-based fallback alerts, only an active cellular signal is required — no data plan needed.
              </div>
            </div>
          </div>

          <div className="faq-card">
            <button className={`faq-trigger ${activeFaq === 4 ? 'active' : ''}`} onClick={() => setActiveFaq(activeFaq === 4 ? null : 4)}>
              <span>Can enterprises deploy SafeRoam for their teams?</span>
              <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.5"><line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" /></svg>
            </button>
            <div className="faq-content" style={{ maxHeight: activeFaq === 4 ? '200px' : '0' }}>
              <div className="faq-inner">
                Yes. The enterprise tier supports multi-user policy configurations, centralized geofence management, and corporate emergency console integration via REST API. Safety corridors can be mapped to specific campus or logistics zones with per-employee escalation priority trees.
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Footer Block */}
      <footer className="footer">
        <div className="footer-inner">
          <div className="footer-top">
            <div className="footer-brand">
              <a href="#" className="logo-container">
                <svg style={{ width: '24px', height: '24px', fill: 'var(--red)' }} viewBox="0 0 1024 1024">
                  <path d="M719.56,905.95c.72.68,1.05,1.05,1.03,1.22,0,.09-.11.13-.27.14-3.48.02-18.94,0-41.83,0-110.3-1.26-335.09,2.71-363.9-1.89-94.43-17.03-167.79-96.68-177.15-191.68-2.04-19.01-1.4-40.3,1.9-58.75.3-1.3.56-1.74.91-1.81,18.44-.13,383.84.04,501.39-.02,3.42.04,7.94.84,11.59,1.91,38.49,11.59,35.97,65.33-3.41,73.13-87.09,2.55-392.82.03-429.5.92-.28.05-.42.26-.38.85.05.9.57,2.82,1.43,5.56,16.49,53.69,65.71,94.27,122.53,99.03,86.27.65,307.68-1.23,331.09.65,8.28,28.44,21.86,51.7,44.49,70.68l.07.07Z" />
                  <path d="M834.84,548.63c-34.2-39.95-82.6-67.45-135.37-74.22-79.51-1-259.81,2.02-289-1.21-48.08-13.36-53.83-79.26-9.21-100.81,2.84-1.56,9.23-3.78,11.42-4.07,22.92-.07,450.67.02,470.97-.03.34-.03.6-.26.86-1.05,3.92-20.48,4.09-44.09,1.45-64.94-12.89-105.88-103.92-190.06-212.41-191.75-95.5-.54-247.36.2-340.82-.09-98.24,9.15-179.11,87.33-193.68,184.14-14.09,85.25,26.11,174.77,99.62,220.43,33.58,21.57,75.69,33.9,117.45,33.65,20.52-.03,236.58.02,312.68,0,68.4-.55,127.42,52.57,139.91,118.12.69,3.04,1.71,6.21,4.04,8.16,2.12,1.89,5.49,2.72,8.44,3.18,21.49,3.19,41.2,11.61,58.02,23.97,1.03.72,2,1.35,2.89,1.8,1.63.83,2.91.97,3.77.19,1.31-1.06,1.64-4.93,1.65-7.26.25-11.06-.33-22.23-1.7-33.03-5.33-42.71-23.5-83.14-50.86-115.04l-.13-.16ZM308.84,369.49c-10.33,22.63-13.69,48.76-9.75,73.27.68,4.3,1.59,8.57,2.7,12.77.46,1.87,1.2,4.39,1.05,5.95-.33,4.11-5.92.93-8.29-.15-23.79-11.78-43.84-30.08-57.88-52.61-55.73-88.86.44-209.13,106.26-219.75,5.99-.55,10.32-.78,15.28-.81,80.71-.04,292.67.03,315.26,0,62.34-.71,118.43,41.31,136.61,99.49.95,2.95,1.93,5.73.82,5.88-19.28.05-280.31-.02-353.98,0-8.22,0-15.14,0-20.46,0-55.71-3.35-104.96,26.18-127.54,75.76l-.09.19Z" />
                  <path d="M865.28,748.45c-14.93-14.68-35.17-23.01-55.95-22.07-23.66-.06-46.37,12.55-59.86,31.85-36.52,53.36,11.7,118.39,55.12,151.62,2.13,1.69,4.82,3.49,7.32,3.75,2.83.37,5.56-1.2,7.78-3.07,16.3-14.15,33.45-32.27,46.31-52.06,23.04-33.81,31.33-78.18-.56-109.86l-.16-.16ZM833.87,820.15c-27.2,32.01-72.07-13.23-40.04-40.64,16.46-13.33,41.47-2.73,45.55,17.29,1.72,7.36-.06,16.8-5.36,23.15l-.15.19Z" />
                </svg>
                <span className="logo-title">SAFE<span>ROAM</span></span>
              </a>
              <p className="footer-desc">
                Open-source passive safety companion and trajectory anomaly detection service.
                Protecting commutes through zero-touch security waterfalls.
              </p>
            </div>

            <div className="footer-links">
              <div className="footer-group">
                <h4>Ecosystem</h4>
                <a href="#features" className="footer-item">Features</a>
                <a href="#telemetry" className="footer-item">Sandbox Simulator</a>
                <a href="#escalation" className="footer-item">Alert Waterfall</a>
              </div>
              <div className="footer-group">
                <h4>Developer</h4>
                <a href="http://github.com/vicky-zen/safe-roam-android" target="_blank" rel="noopener noreferrer" className="footer-item">Android Client</a>
                <a href="https://github.com/vicky-zen/safe-roam-anomaly" target="_blank" rel="noopener noreferrer" className="footer-item">Backend Service</a>
                <a href="#codebase" className="footer-item">Security Audits</a>
              </div>
              <div className="footer-group">
                <h4>Accountability</h4>
                <a href="#privacy" className="footer-item">Zero-Logs Policy</a>
                <a href="#terms" className="footer-item">Disclosures</a>
              </div>
            </div>
          </div>

          <div className="footer-bottom">
            <p>© 2026 SafeRoam Technologies Inc. Released under MIT License.</p>
            <div className="footer-bottom-links">
              <a href="#privacy">Privacy</a>
              <a href="#terms">Terms</a>
            </div>
          </div>
        </div>
      </footer>

      {/* Scroll to Top Button */}
      <button
        className={`scroll-top-btn${showScrollTop ? '' : ' hidden'}`}
        onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
        title="Back to top"
        aria-label="Scroll to top"
      >
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
          <polyline points="18 15 12 9 6 15" />
        </svg>
      </button>
    </div>
  );
}
