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
      // Dynamic inject leaflet stylesheet to avoid bundler resolution issues
      if (!document.getElementById('leaflet-cdn-css')) {
        const link = document.createElement('link');
        link.id = 'leaflet-cdn-css';
        link.rel = 'stylesheet';
        link.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
        document.head.appendChild(link);
      }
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

  loadLiveSnapshot(): void {
    this.adminService.getLiveOperations().subscribe({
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
      withCredentials: true,
      transports: ['websocket', 'polling']
    });

    this.socket.on('connect', () => {
      this.socket?.emit('join_admin_feed');
    });

    // Listen to updates
    this.socket.on('session_updated', () => {
      this.loadLiveSnapshot();
    });

    this.socket.on('alert_updated', (data) => {
      this.messageService.add({
        severity: 'warn',
        summary: 'distress signal'.toUpperCase(),
        detail: `New anomaly alert: ${data.alertType || 'SOS alert'} reported.`
      });
      this.loadLiveSnapshot();
    });
  }

  initMap(): void {
    if (!this.isBrowser) return;

    if (!this.map) {
      this.map = L.map('live-map').setView([20.5937, 78.9629], 5);
      L.tileLayer('https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png', {
        attribution: '&copy; OpenStreetMap &copy; CARTO'
      }).addTo(this.map);
      this.markersGroup.addTo(this.map);
    }

    this.updateMapMarkers();
  }

  updateMapMarkers(): void {
    if (!this.map) return;
    this.markersGroup.clearLayers();

    // Leaflet icon shadow fix in Angular
    const defaultIcon = L.icon({
      iconUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png',
      shadowUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png',
      iconSize: [25, 41],
      iconAnchor: [12, 41]
    });

    const sosIcon = L.icon({
      iconUrl: 'https://raw.githubusercontent.com/pointhi/leaflet-color-markers/master/img/marker-icon-2x-red.png',
      shadowUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png',
      iconSize: [25, 41],
      iconAnchor: [12, 41]
    });

    // 1. Plot Active Trips
    this.activeSessions().forEach(s => {
      if (s.lastLat && s.lastLng) {
        const marker = L.marker([parseFloat(s.lastLat), parseFloat(s.lastLng)], { icon: defaultIcon });
        marker.bindPopup(`<b>${s.name || 'Citizen'}</b><br>Mode: ${s.startedAt}`);
        this.markersGroup.addLayer(marker);
      }
    });

    // 2. Plot Active SOS signals (red marker + circle pulse)
    this.activeSosSessions().forEach(s => {
      if (s.lastLat && s.lastLng) {
        const lat = parseFloat(s.lastLat);
        const lng = parseFloat(s.lastLng);
        const marker = L.marker([lat, lng], { icon: sosIcon });
        marker.bindPopup(`<b>Distress Alarm: ${s.name}</b><br>Reason: ${s.sosMessage || 'SOS Alert'}`);
        this.markersGroup.addLayer(marker);

        const circle = L.circle([lat, lng], {
          color: '#df1b41',
          fillColor: '#f8d7da',
          fillOpacity: 0.35,
          radius: 300
        });
        this.markersGroup.addLayer(circle);
      }
    });
  }

  locateSession(lat: string | null, lng: string | null): void {
    if (this.map && lat && lng) {
      this.map.setView([parseFloat(lat), parseFloat(lng)], 16);
    }
  }
}
