import { Component, OnInit, OnDestroy, signal, inject, PLATFORM_ID } from '@angular/core';
import { CommonModule, isPlatformBrowser } from '@angular/common';
import { AdminService } from '../../services/admin.service';
import { MessageService } from 'primeng/api';
import { TableModule } from 'primeng/table';
import { ButtonModule } from 'primeng/button';
import { io, Socket } from 'socket.io-client';
import * as L from 'leaflet';
import { apiOrigin } from '../../core/api-origin';
import { SafeIconComponent } from '../ui/safe-icon/safe-icon.component';

@Component({
  selector: 'app-operations-live',
  standalone: true,
  imports: [CommonModule, TableModule, ButtonModule, SafeIconComponent],
  templateUrl: './operations-live.component.html',
  styleUrl: './operations-live.component.scss'
})
export class OperationsLiveComponent implements OnInit, OnDestroy {
  private adminService = inject(AdminService);
  private messageService = inject(MessageService);
  private platformId = inject(PLATFORM_ID);

  private map: L.Map | null = null;
  private socket: Socket | null = null;
  private markersGroup = L.layerGroup();
  private isBrowser = false;

  stats = signal({
    activeUsersCount: 0,
    activeTripsCount: 0,
    activeSosCount: 0,
    pendingZonesCount: 0,
    activeAlertsCount: 0
  });

  activeSessions = signal<any[]>([]);
  activeSosSessions = signal<any[]>([]);
  activeAlerts = signal<any[]>([]);

  ngOnInit(): void {
    this.isBrowser = isPlatformBrowser(this.platformId);
    if (this.isBrowser) {
      this.loadLiveSnapshot();
      this.initWebSocket();
    }
  }

  ngOnDestroy(): void {
    if (this.socket) {
      this.socket.disconnect();
    }
    if (this.map) {
      this.map.remove();
    }
  }

  loadLiveSnapshot(background = false): void {
    this.adminService.getLiveOperations({ background }).subscribe({
      next: (res) => {
        if (res.success) {
          const data = res.data;
          this.stats.set({
            activeUsersCount: data.activeUsersCount,
            activeTripsCount: data.activeTripsCount,
            activeSosCount: data.activeSosCount,
            pendingZonesCount: data.pendingZonesCount,
            activeAlertsCount: data.activeAlertsCount
          });
          this.activeSessions.set(data.activeSessions || []);
          this.activeSosSessions.set(data.activeSosSessions || []);
          this.activeAlerts.set(data.activeAlerts || []);

          setTimeout(() => this.initMap(), 100);
        }
      },
      error: () => this.messageService.add({ severity: 'error', summary: 'Sync Error', detail: 'Failed to retrieve live operations stream' })
    });
  }

  initWebSocket(): void {
    this.socket = io(apiOrigin() || window.location.origin, {
      path: '/api/socket.io',
      withCredentials: true,
      transports: ['websocket', 'polling']
    });

    // Server automatically joins authenticated admins into admin_room on connect
    this.socket.on('location:update', () => {
      this.loadLiveSnapshot(true);
    });

    this.socket.on('session:status', () => {
      this.loadLiveSnapshot(true);
    });

    this.socket.on('sos:alert', (data) => {
      this.messageService.add({
        severity: 'error',
        summary: 'DISTRESS SIGNAL',
        detail: `Critical SOS alert: ${data?.alertType || 'Manual SOS'} reported.`
      });
      this.loadLiveSnapshot(true);
    });

    this.socket.on('alert:status', (data) => {
      this.messageService.add({
        severity: 'warn',
        summary: 'ALERT UPDATE',
        detail: `Alert ${data?.alertId ? `#${String(data.alertId).slice(0, 8)}` : ''} status updated to ${data?.status || 'active'}.`
      });
      this.loadLiveSnapshot(true);
    });
  }

  initMap(): void {
    if (!this.isBrowser) return;

    if (!this.map) {
      this.map = L.map('live-map').setView([20.5937, 78.9629], 5);
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; OpenStreetMap contributors',
        maxZoom: 19
      }).addTo(this.map);
      this.markersGroup.addTo(this.map);
    }

    this.updateMapMarkers();
  }

  updateMapMarkers(): void {
    if (!this.map) return;
    this.markersGroup.clearLayers();

    // CSP-safe local inline SVG markers (zero external CDN requests)
    const createSvgPin = (fill: string, ring: string) =>
      L.divIcon({
        className: 'saferoam-map-pin',
        html: `<svg width="26" height="34" viewBox="0 0 26 34" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
          <path d="M13 0C5.8 0 0 5.8 0 13c0 9.1 13 21 13 21s13-11.9 13-21C26 5.8 20.2 0 13 0z" fill="${fill}" stroke="${ring}" stroke-width="2"/>
          <circle cx="13" cy="13" r="5" fill="#ffffff"/>
        </svg>`,
        iconSize: [26, 34],
        iconAnchor: [13, 34],
        popupAnchor: [0, -30]
      });

    const defaultIcon = createSvgPin('#2563eb', '#1e3a8a');
    const sosIcon = createSvgPin('#dc2626', '#7f1d1d');

    // 1. Plot Active Trips
    this.activeSessions().forEach(s => {
      const coords = this.parseCoords(s.lastLat, s.lastLng);
      if (coords) {
        const marker = L.marker([coords.lat, coords.lng], { icon: defaultIcon });
        marker.bindPopup(`<b>${s.name || 'Citizen'}</b><br>Mode: ${s.startedAt}`);
        this.markersGroup.addLayer(marker);
      }
    });

    // 2. Plot Active SOS signals (red marker + circle pulse)
    this.activeSosSessions().forEach(s => {
      const coords = this.parseCoords(s.lastLat, s.lastLng);
      if (coords) {
        const marker = L.marker([coords.lat, coords.lng], { icon: sosIcon });
        marker.bindPopup(`<b>Distress Alarm: ${s.name}</b><br>Reason: ${s.sosMessage || 'SOS Alert'}`);
        this.markersGroup.addLayer(marker);

        const circle = L.circle([coords.lat, coords.lng], {
          color: '#df1b41',
          fillColor: '#f8d7da',
          fillOpacity: 0.35,
          radius: 300
        });
        this.markersGroup.addLayer(circle);
      }
    });
  }

  parseCoords(lat: string | null | undefined, lng: string | null | undefined): { lat: number; lng: number } | null {
    if (lat == null || lng == null || String(lat).trim() === '' || String(lng).trim() === '') {
      return null;
    }
    const parsedLat = Number(lat);
    const parsedLng = Number(lng);
    if (!Number.isFinite(parsedLat) || !Number.isFinite(parsedLng)) {
      return null;
    }
    return { lat: parsedLat, lng: parsedLng };
  }

  locateSession(lat: string | null, lng: string | null): void {
    const coords = this.parseCoords(lat, lng);
    if (this.map && coords) {
      this.map.setView([coords.lat, coords.lng], 16);
    }
  }
}
