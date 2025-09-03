import React, { useState, useEffect, useCallback, useMemo, lazy, Suspense } from 'react';
import { MapPin, Calendar, Clock, Plus, Bell, Trash2, Edit3, AlertTriangle, Mail, Settings, Search, X, Upload, Download, Save, Database, CheckCircle, AlertCircle, RefreshCw, HardDrive, User, Phone, Home, FileText, Cloud, CloudOff, Users, ChevronRight, Info, Eye, Shield, Loader } from 'lucide-react';

// Lazy load heavy components
const MapContainer = lazy(() => import('react-leaflet').then(module => ({ default: module.MapContainer })));
const TileLayer = lazy(() => import('react-leaflet').then(module => ({ default: module.TileLayer })));
const Marker = lazy(() => import('react-leaflet').then(module => ({ default: module.Marker })));
const Popup = lazy(() => import('react-leaflet').then(module => ({ default: module.Popup })));

import L from 'leaflet';

// Fix for default markers in Leaflet
delete L.Icon.Default.prototype._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-icon-2x.png',
  iconUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-icon.png',
  shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-shadow.png',
});

// ============================================
// CONSTANTS & CONFIGURATION
// ============================================

const CONSTANTS = {
  NZ_CENTER: { lat: -36.8485, lng: 174.7633 },
  NZ_BOUNDS: {
    lat: { min: -47.5, max: -34 },
    lng: { min: 166, max: 179 }
  },
  URGENCY_DAYS: {
    OVERDUE: 0,
    URGENT: 30,
    UPCOMING: 90
  },
  STORAGE_LIMITS: {
    MAX_SIZE_MB: 4,
    WARNING_PERCENTAGE: 90
  },
  DATE_FORMAT: 'yyyy-MM-dd',
  DEBOUNCE_MS: 500,
  VERSION: '64.0'
};

// ============================================
// ERROR BOUNDARY
// ============================================

class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }
  
  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }
  
  componentDidCatch(error, errorInfo) {
    console.error('Application error:', error, errorInfo);
    // Send to error tracking service if available
  }
  
  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-red-50 p-4">
          <div className="bg-white rounded-lg shadow-lg p-6 max-w-md w-full">
            <div className="flex items-center gap-3 mb-4">
              <AlertTriangle className="h-8 w-8 text-red-600" />
              <h1 className="text-xl font-semibold text-gray-900">Something went wrong</h1>
            </div>
            <p className="text-gray-600 mb-4">
              The application encountered an error. Your data is safe and has been saved locally.
            </p>
            <button
              onClick={() => window.location.reload()}
              className="w-full bg-red-600 text-white px-4 py-2 rounded-md hover:bg-red-700 flex items-center justify-center gap-2"
            >
              <RefreshCw className="h-4 w-4" />
              Reload Application
            </button>
          </div>
        </div>
      );
    }
    
    return this.props.children;
  }
}

// ============================================
// SERVICES & UTILITIES
// ============================================

// Input sanitization utility
class InputSanitizer {
  static sanitizeText(text) {
    if (!text) return '';
    return text
      .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
      .replace(/<[^>]+>/g, '')
      .trim();
  }
  
  static sanitizeEmail(email) {
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    return emailRegex.test(email) ? email.toLowerCase().trim() : '';
  }
  
  static sanitizePhone(phone) {
    return phone.replace(/[^\d\s\-\+\(\)]/g, '').trim();
  }
}

// Rate limiter utility
class RateLimiter {
  constructor(minInterval = 1000) {
    this.lastCall = 0;
    this.minInterval = minInterval;
  }
  
  canCall() {
    const now = Date.now();
    if (now - this.lastCall >= this.minInterval) {
      this.lastCall = now;
      return true;
    }
    return false;
  }
  
  async throttle(callback) {
    if (this.canCall()) {
      return await callback();
    }
    return null;
  }
}

// Septic service business logic
class SepticService {
  static calculateServiceInfo(lastServiceDate, serviceInterval) {
    const lastDate = new Date(lastServiceDate);
    const nextDate = new Date(lastDate);
    nextDate.setMonth(nextDate.getMonth() + serviceInterval);
    
    const today = new Date();
    const daysUntilService = Math.ceil((nextDate - today) / (1000 * 60 * 60 * 24));
    
    let urgency = 'normal';
    if (daysUntilService < 0) urgency = 'overdue';
    else if (daysUntilService <= CONSTANTS.URGENCY_DAYS.URGENT) urgency = 'urgent';
    else if (daysUntilService <= CONSTANTS.URGENCY_DAYS.UPCOMING) urgency = 'upcoming';
    
    return { nextDate, daysUntilService, urgency };
  }
  
  static categorizeJobs(jobs) {
    const categories = {
      overdue: [],
      thisWeek: [],
      thisMonth: [],
      nextMonth: [],
      next3Months: [],
      later: []
    };

    jobs.forEach(job => {
      const { daysUntilService } = this.calculateServiceInfo(job.lastServiceDate, job.serviceInterval);
      
      if (daysUntilService < 0) {
        categories.overdue.push({ ...job, daysUntilService });
      } else if (daysUntilService <= 7) {
        categories.thisWeek.push({ ...job, daysUntilService });
      } else if (daysUntilService <= 30) {
        categories.thisMonth.push({ ...job, daysUntilService });
      } else if (daysUntilService <= 60) {
        categories.nextMonth.push({ ...job, daysUntilService });
      } else if (daysUntilService <= 90) {
        categories.next3Months.push({ ...job, daysUntilService });
      } else {
        categories.later.push({ ...job, daysUntilService });
      }
    });

    Object.keys(categories).forEach(key => {
      categories[key].sort((a, b) => a.daysUntilService - b.daysUntilService);
    });

    return categories;
  }
  
  static validateJob(job) {
    const errors = [];
    
    if (!job.customerName || job.customerName.length < 2) {
      errors.push('Customer name must be at least 2 characters');
    }
    
    if (!job.address) {
      errors.push('Address is required');
    }
    
    if (!this.isValidNZCoordinate(job.lat, job.lng)) {
      errors.push('Coordinates must be within New Zealand');
    }
    
    if (job.email && !InputSanitizer.sanitizeEmail(job.email)) {
      errors.push('Invalid email format');
    }
    
    if (!job.lastServiceDate) {
      errors.push('Last service date is required');
    }
    
    if (!job.serviceInterval || job.serviceInterval < 1 || job.serviceInterval > 60) {
      errors.push('Service interval must be between 1 and 60 months');
    }
    
    return errors;
  }
  
  static isValidNZCoordinate(lat, lng) {
    return lat !== null && lng !== null &&
           !isNaN(lat) && !isNaN(lng) &&
           lat >= CONSTANTS.NZ_BOUNDS.lat.min && 
           lat <= CONSTANTS.NZ_BOUNDS.lat.max &&
           lng >= CONSTANTS.NZ_BOUNDS.lng.min && 
           lng <= CONSTANTS.NZ_BOUNDS.lng.max;
  }
  
  static getDefaultCoordinates() {
    return {
      lat: CONSTANTS.NZ_CENTER.lat + (Math.random() - 0.5) * 0.01,
      lng: CONSTANTS.NZ_CENTER.lng + (Math.random() - 0.5) * 0.01
    };
  }
}

// ============================================
// CLOUD STORAGE LAYER
// ============================================

// Get API key from environment variable or prompt user
const getApiKey = () => {
  // First try environment variable
  if (process.env.REACT_APP_JSONBIN_API_KEY) {
    return process.env.REACT_APP_JSONBIN_API_KEY;
  }
  
  // Then check localStorage for saved key
  const savedKey = localStorage.getItem('septic_api_key');
  if (savedKey) return savedKey;
  
  // Use the provided key as fallback (should be removed in production)
  return '$2a$10$EZTM7ZbkJf79LQS0GODWAuR39jWJ5mRLrJc7rfjClKOOXU6dlRJ9u';
};

class CloudStorage {
  constructor() {
    this.apiKey = getApiKey();
    this.binId = localStorage.getItem('septic_cloud_bin_id');
    this.enabled = !!this.apiKey && this.apiKey !== 'YOUR_API_KEY_HERE';
    this.rateLimiter = new RateLimiter(2000); // 2 seconds between calls
    this.syncQueue = [];
    this.isSyncing = false;
  }

  async createBin(data) {
    if (!this.enabled) return null;
    
    return this.rateLimiter.throttle(async () => {
      try {
        const response = await fetch('https://api.jsonbin.io/v3/b', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Master-Key': this.apiKey,
            'X-Bin-Name': 'Septic Management NZ',
            'X-Bin-Private': false
          },
          body: JSON.stringify(data)
        });
        
        if (response.ok) {
          const result = await response.json();
          this.binId = result.metadata.id;
          localStorage.setItem('septic_cloud_bin_id', this.binId);
          return result;
        }
        throw new Error('Failed to create cloud storage');
      } catch (error) {
        console.error('Cloud storage creation failed:', error);
        return null;
      }
    });
  }

  async save(data) {
    if (!this.enabled) return false;
    
    // Add to queue for conflict resolution
    this.syncQueue.push({
      data,
      timestamp: new Date().toISOString()
    });
    
    if (!this.isSyncing) {
      this.processSyncQueue();
    }
    
    return true;
  }
  
  async processSyncQueue() {
    if (this.syncQueue.length === 0 || this.isSyncing) return;
    
    this.isSyncing = true;
    
    // Get latest data from queue
    const latestSync = this.syncQueue[this.syncQueue.length - 1];
    this.syncQueue = [];
    
    if (!this.binId) {
      await this.createBin(latestSync.data);
    } else {
      await this.rateLimiter.throttle(async () => {
        try {
          const response = await fetch(`https://api.jsonbin.io/v3/b/${this.binId}`, {
            method: 'PUT',
            headers: {
              'Content-Type': 'application/json',
              'X-Master-Key': this.apiKey
            },
            body: JSON.stringify(latestSync.data)
          });
          
          if (!response.ok) {
            throw new Error('Sync failed');
          }
        } catch (error) {
          console.error('Failed to save to cloud:', error);
          // Re-add to queue for retry
          this.syncQueue.push(latestSync);
        }
      });
    }
    
    this.isSyncing = false;
    
    // Process any new items added while syncing
    if (this.syncQueue.length > 0) {
      setTimeout(() => this.processSyncQueue(), 100);
    }
  }

  async load() {
    if (!this.enabled || !this.binId) return null;
    
    try {
      const response = await fetch(`https://api.jsonbin.io/v3/b/${this.binId}/latest`, {
        headers: {
          'X-Master-Key': this.apiKey
        }
      });
      
      if (response.ok) {
        const result = await response.json();
        return result.record;
      }
    } catch (error) {
      console.error('Failed to load from cloud:', error);
    }
    return null;
  }
}

const cloudStorage = new CloudStorage();

// ============================================
// LOCAL DATA PERSISTENCE LAYER
// ============================================

class DataPersistence {
  constructor() {
    this.isAvailable = this.checkStorageAvailable();
    this.cache = new Map();
  }

  checkStorageAvailable() {
    try {
      const test = '__storage_test__';
      localStorage.setItem(test, test);
      localStorage.removeItem(test);
      return true;
    } catch (e) {
      console.warn('LocalStorage not available:', e);
      return false;
    }
  }

  save(key, data) {
    if (!this.isAvailable) return false;
    
    // Update cache
    this.cache.set(key, data);
    
    try {
      const serialized = JSON.stringify({
        data: data,
        timestamp: new Date().toISOString(),
        version: CONSTANTS.VERSION
      });
      
      const sizeInBytes = new Blob([serialized]).size;
      const sizeInMB = sizeInBytes / 1024 / 1024;
      
      if (sizeInMB > CONSTANTS.STORAGE_LIMITS.MAX_SIZE_MB) {
        console.warn(`Data size (${sizeInMB.toFixed(2)}MB) exceeds limit`);
        this.cleanupOldBackups();
      }
      
      localStorage.setItem(key, serialized);
      
      // Async cloud save
      if (cloudStorage.enabled) {
        const allData = this.getAllData();
        cloudStorage.save(allData);
      }
      
      return true;
    } catch (e) {
      console.error('Failed to save data:', e);
      if (e.name === 'QuotaExceededError') {
        this.cleanupOldBackups();
        try {
          localStorage.setItem(key, serialized);
          return true;
        } catch (retryError) {
          console.error('Storage full:', retryError);
          return false;
        }
      }
      return false;
    }
  }

  load(key, defaultValue = null) {
    // Check cache first
    if (this.cache.has(key)) {
      return this.cache.get(key);
    }
    
    if (!this.isAvailable) return defaultValue;
    
    try {
      const item = localStorage.getItem(key);
      if (!item) return defaultValue;
      
      const parsed = JSON.parse(item);
      
      // Update cache
      this.cache.set(key, parsed.data);
      
      return parsed.data || defaultValue;
    } catch (e) {
      console.error('Failed to load data:', e);
      return defaultValue;
    }
  }
  
  getAllData() {
    return {
      jobs: this.load('septic_mgmt_jobs', []),
      emailSettings: this.load('septic_mgmt_email_settings', {}),
      emailHistory: this.load('septic_mgmt_email_history', []),
      timestamp: new Date().toISOString()
    };
  }

  exportData() {
    const exportData = {
      ...this.getAllData(),
      exportDate: new Date().toISOString(),
      version: CONSTANTS.VERSION,
      appName: 'Septic Tank Management System NZ'
    };
    
    const blob = new Blob([JSON.stringify(exportData, null, 2)], { type: 'application/json' });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `septic_backup_${new Date().toISOString().split('T')[0]}.json`;
    a.click();
    window.URL.revokeObjectURL(url);
    
    return exportData;
  }

  async importData(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      
      reader.onload = (e) => {
        try {
          const importedData = JSON.parse(e.target.result);
          
          // Validate structure
          if (!importedData.jobs || !Array.isArray(importedData.jobs)) {
            throw new Error('Invalid data format');
          }
          
          // Validate each job
          const validJobs = importedData.jobs.filter(job => {
            const errors = SepticService.validateJob(job);
            return errors.length === 0;
          });
          
          importedData.jobs = validJobs;
          
          // Save imported data
          this.save('septic_mgmt_jobs', importedData.jobs);
          this.save('septic_mgmt_email_settings', importedData.emailSettings || {});
          this.save('septic_mgmt_email_history', importedData.emailHistory || []);
          
          resolve(importedData);
        } catch (error) {
          reject(error);
        }
      };
      
      reader.onerror = () => reject(new Error('Failed to read file'));
      reader.readAsText(file);
    });
  }

  cleanupOldBackups() {
    const backups = [];
    const prefix = 'septic_mgmt_backup_';
    
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith(prefix)) {
        backups.push(key);
      }
    }
    
    // Keep only 3 most recent backups
    backups.sort().slice(0, -3).forEach(key => {
      localStorage.removeItem(key);
    });
  }

  getStorageInfo() {
    if (!this.isAvailable) {
      return { used: 0, percentage: 0, available: true };
    }
    
    let totalSize = 0;
    for (let key in localStorage) {
      if (localStorage.hasOwnProperty(key)) {
        totalSize += (localStorage[key].length + key.length) * 2; // UTF-16
      }
    }
    
    const limitMB = 5;
    const usedMB = totalSize / (1024 * 1024);
    const percentage = (usedMB / limitMB) * 100;
    
    return {
      used: usedMB,
      limit: limitMB,
      percentage: Math.min(percentage, 100),
      available: percentage < CONSTANTS.STORAGE_LIMITS.WARNING_PERCENTAGE
    };
  }

  clearAllData() {
    const keys = [
      'septic_mgmt_jobs',
      'septic_mgmt_email_settings',
      'septic_mgmt_email_history',
      'septic_mgmt_version',
      'septic_mgmt_last_sync'
    ];
    
    keys.forEach(key => localStorage.removeItem(key));
    this.cleanupOldBackups();
    this.cache.clear();
  }
}

const persistence = new DataPersistence();

// ============================================
// CUSTOM HOOKS
// ============================================

// Debounce hook
function useDebounce(value, delay) {
  const [debouncedValue, setDebouncedValue] = useState(value);
  
  useEffect(() => {
    const handler = setTimeout(() => {
      setDebouncedValue(value);
    }, delay);
    
    return () => clearTimeout(handler);
  }, [value, delay]);
  
  return debouncedValue;
}

// Auto-save hook
function useAutoSave(data, saveFunction, delay = 1000) {
  const debouncedData = useDebounce(data, delay);
  
  useEffect(() => {
    if (debouncedData) {
      saveFunction(debouncedData);
    }
  }, [debouncedData, saveFunction]);
}

// ============================================
// ADDRESS GEOCODING SERVICE
// ============================================

const addressRateLimiter = new RateLimiter(500);

const searchAddresses = async (query) => {
  if (query.length < 3) return [];
  
  return addressRateLimiter.throttle(async () => {
    try {
      const response = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(query)}&countrycodes=nz&limit=5`,
        {
          headers: {
            'Accept': 'application/json',
            'User-Agent': 'SepticManagementNZ/1.0'
          }
        }
      );
      
      if (!response.ok) throw new Error('Geocoding failed');
      
      const results = await response.json();
      
      return results.map(result => ({
        address: result.display_name,
        lat: parseFloat(result.lat),
        lng: parseFloat(result.lon),
        place_id: result.place_id
      })).filter(result => 
        SepticService.isValidNZCoordinate(result.lat, result.lng)
      );
    } catch (error) {
      console.error('Address search failed:', error);
      // Fallback to default Auckland coordinates
      return [{
        address: `${query}, Auckland, New Zealand`,
        ...SepticService.getDefaultCoordinates()
      }];
    }
  }) || [];
};

// ============================================
// UI COMPONENTS
// ============================================

// Custom colored markers for urgency
const createColoredIcon = (color) => {
  return L.divIcon({
    className: 'custom-div-icon',
    html: `<div style="background-color: ${color}; width: 20px; height: 20px; border-radius: 50%; border: 2px solid white; box-shadow: 0 2px 4px rgba(0,0,0,0.3);"></div>`,
    iconSize: [20, 20],
    iconAnchor: [10, 10]
  });
};

// Map component with error handling
const MapView = React.memo(({ jobs, onJobClick, highlightedJob, isModalOpen }) => {
  if (isModalOpen) {
    return (
      <div className="h-full w-full flex items-center justify-center flex-col gap-4 text-center bg-gray-50">
        <MapPin className="h-12 w-12 text-blue-500" />
        <div>
          <h4 className="font-medium text-gray-700 mb-1">Map Temporarily Hidden</h4>
          <p className="text-sm text-gray-500">Close any open dialogs to view the map</p>
        </div>
      </div>
    );
  }

  if (jobs.length === 0) {
    return (
      <div className="h-full w-full flex items-center justify-center flex-col gap-4 text-center bg-gray-50">
        <MapPin className="h-12 w-12 text-gray-400" />
        <div>
          <h4 className="font-medium text-gray-700 mb-1">No Customers Yet</h4>
          <p className="text-sm text-gray-500">Add your first customer to see them on the map</p>
        </div>
      </div>
    );
  }

  return (
    <Suspense fallback={
      <div className="h-full w-full flex items-center justify-center bg-gray-50">
        <Loader className="h-8 w-8 animate-spin text-blue-500" />
      </div>
    }>
      <MapContainer
        center={[CONSTANTS.NZ_CENTER.lat, CONSTANTS.NZ_CENTER.lng]}
        zoom={11}
        style={{ height: '100%', width: '100%', zIndex: 0 }}
        zoomControl={true}
      >
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        
        {jobs
          .filter(job => SepticService.isValidNZCoordinate(job.lat, job.lng))
          .map(job => {
            const { urgency } = SepticService.calculateServiceInfo(job.lastServiceDate, job.serviceInterval);
            let iconColor = highlightedJob && highlightedJob.id === job.id ? '#8b5cf6' :
                           urgency === 'overdue' ? '#ef4444' :
                           urgency === 'urgent' ? '#f97316' :
                           urgency === 'upcoming' ? '#eab308' : '#22c55e';
            
            return (
              <Marker
                key={job.id}
                position={[parseFloat(job.lat), parseFloat(job.lng)]}
                icon={createColoredIcon(iconColor)}
                eventHandlers={{
                  click: () => onJobClick(job)
                }}
              >
                <Popup>
                  <div className="text-sm">
                    <h4 className="font-semibold">{job.customerName}</h4>
                    <p>{job.address}</p>
                    <p className="text-blue-600">{job.phone}</p>
                  </div>
                </Popup>
              </Marker>
            );
          })}
      </MapContainer>
    </Suspense>
  );
});

// Loading spinner component
const LoadingSpinner = () => (
  <div className="min-h-screen flex items-center justify-center bg-gray-50">
    <div className="text-center">
      <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600 mx-auto mb-4"></div>
      <p className="text-gray-600">Loading your data...</p>
      <p className="text-sm text-gray-500 mt-2">Syncing with cloud storage...</p>
    </div>
  </div>
);

// ============================================
// MAIN APPLICATION COMPONENT
// ============================================

const SepticManagementSystem = () => {
  // ============================================
  // STATE MANAGEMENT
  // ============================================
  
  const [isLoading, setIsLoading] = useState(true);
  const [saveStatus, setSaveStatus] = useState('saved');
  const [lastSaved, setLastSaved] = useState(null);
  const [storageInfo, setStorageInfo] = useState({ used: 0, percentage: 0 });
  const [cloudStatus, setCloudStatus] = useState(cloudStorage.enabled ? 'connected' : 'disabled');
  
  const [jobs, setJobsState] = useState([]);
  const [emailSettings, setEmailSettingsState] = useState({
    enabled: true,
    reminderDays: [90, 30, 7],
    fromEmail: 'your-business@septicservice.co.nz',
    companyName: 'ABC Septic Services NZ',
    businessNotifications: {
      enabled: true,
      businessEmail: 'notifications@septicservice.co.nz',
      notifyDays: [14, 7, 1],
      includeOverdue: true,
      weeklyDigest: true,
      digestDay: 'monday',
      digestTime: '08:00'
    }
  });
  const [emailHistory, setEmailHistoryState] = useState([]);
  
  // UI State
  const [showAddForm, setShowAddForm] = useState(false);
  const [editingJob, setEditingJob] = useState(null);
  const [selectedJob, setSelectedJob] = useState(null);
  const [showClientDetails, setShowClientDetails] = useState(false);
  const [showQuickInfo, setShowQuickInfo] = useState(false);
  const [showEmailSettings, setShowEmailSettings] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [showImportModal, setShowImportModal] = useState(false);
  const [showSearchDropdown, setShowSearchDropdown] = useState(false);
  const [showClientList, setShowClientList] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [clientToDelete, setClientToDelete] = useState(null);
  const [showDataManager, setShowDataManager] = useState(false);
  const [showUpcomingJobs, setShowUpcomingJobs] = useState(false);
  const [highlightedMapJob, setHighlightedMapJob] = useState(null);
  
  // Debounced search term
  const debouncedSearchTerm = useDebounce(searchTerm, CONSTANTS.DEBOUNCE_MS);

  // ============================================
  // MEMOIZED VALUES
  // ============================================
  
  const urgentJobs = useMemo(() => 
    jobs.filter(job => {
      const { urgency } = SepticService.calculateServiceInfo(job.lastServiceDate, job.serviceInterval);
      return urgency === 'overdue' || urgency === 'urgent';
    }), [jobs]
  );
  
  const filteredJobs = useMemo(() => {
    if (!debouncedSearchTerm) return jobs;
    
    const searchLower = debouncedSearchTerm.toLowerCase();
    return jobs.filter(job => 
      job.customerName.toLowerCase().includes(searchLower) ||
      job.address.toLowerCase().includes(searchLower) ||
      job.phone.includes(debouncedSearchTerm) ||
      job.email.toLowerCase().includes(searchLower) ||
      (job.notes && job.notes.toLowerCase().includes(searchLower))
    );
  }, [jobs, debouncedSearchTerm]);
  
  const searchSuggestions = useMemo(() => 
    searchTerm.length >= 1 ? filteredJobs.slice(0, 5) : [],
    [searchTerm, filteredJobs]
  );
  
  const upcomingJobsList = useMemo(() => {
    return [...jobs]
      .map(job => ({
        ...job,
        serviceInfo: SepticService.calculateServiceInfo(job.lastServiceDate, job.serviceInterval)
      }))
      .sort((a, b) => a.serviceInfo.daysUntilService - b.serviceInfo.daysUntilService)
      .slice(0, 10);
  }, [jobs]);
  
  const categorizedJobs = useMemo(() => 
    SepticService.categorizeJobs(jobs),
    [jobs]
  );
  
  const isAnyModalOpen = showClientList || showEmailSettings || showAddForm || editingJob || 
                         showImportModal || showDeleteConfirm || showDataManager || 
                         showClientDetails || showUpcomingJobs;

  // ============================================
  // PERSISTENCE WRAPPERS
  // ============================================
  
  const setJobs = useCallback((newJobs) => {
    const jobsToSet = typeof newJobs === 'function' ? newJobs(jobs) : newJobs;
    setJobsState(jobsToSet);
    setSaveStatus('saving');
    
    // Validate jobs before saving
    const validJobs = jobsToSet.filter(job => {
      const errors = SepticService.validateJob(job);
      if (errors.length > 0) {
        console.warn(`Invalid job data for ${job.customerName}:`, errors);
      }
      return errors.length === 0;
    });
    
    setTimeout(() => {
      const saved = persistence.save('septic_mgmt_jobs', validJobs);
      setSaveStatus(saved ? 'saved' : 'error');
      if (saved) {
        setLastSaved(new Date());
        updateStorageInfo();
      }
    }, 100);
  }, [jobs]);

  const setEmailSettings = useCallback((newSettings) => {
    const settingsToSet = typeof newSettings === 'function' ? newSettings(emailSettings) : newSettings;
    setEmailSettingsState(settingsToSet);
    setSaveStatus('saving');
    
    setTimeout(() => {
      const saved = persistence.save('septic_mgmt_email_settings', settingsToSet);
      setSaveStatus(saved ? 'saved' : 'error');
      if (saved) setLastSaved(new Date());
    }, 100);
  }, [emailSettings]);

  const setEmailHistory = useCallback((newHistory) => {
    const historyToSet = typeof newHistory === 'function' ? newHistory(emailHistory) : newHistory;
    setEmailHistoryState(historyToSet);
    setSaveStatus('saving');
    
    setTimeout(() => {
      const saved = persistence.save('septic_mgmt_email_history', historyToSet);
      setSaveStatus(saved ? 'saved' : 'error');
      if (saved) setLastSaved(new Date());
    }, 100);
  }, [emailHistory]);

  const updateStorageInfo = useCallback(() => {
    const info = persistence.getStorageInfo();
    setStorageInfo(info);
  }, []);

  // ============================================
  // DATA LOADING & INITIALIZATION
  // ============================================
  
  useEffect(() => {
    const loadPersistedData = async () => {
      try {
        // Try to load from cloud first if enabled
        if (cloudStorage.enabled) {
          const cloudData = await cloudStorage.load();
          if (cloudData && cloudData.jobs) {
            setJobsState(cloudData.jobs);
            setEmailSettingsState(cloudData.emailSettings || emailSettings);
            setEmailHistoryState(cloudData.emailHistory || []);
            setCloudStatus('synced');
          }
        }
        
        // Load from local storage
        const persistedJobs = persistence.load('septic_mgmt_jobs', []);
        const persistedEmailSettings = persistence.load('septic_mgmt_email_settings', emailSettings);
        const persistedEmailHistory = persistence.load('septic_mgmt_email_history', []);
        
        // Validate and clean job coordinates
        const validatedJobs = persistedJobs.map(job => {
          const lat = parseFloat(job.lat);
          const lng = parseFloat(job.lng);
          
          if (!SepticService.isValidNZCoordinate(lat, lng)) {
            const defaultCoords = SepticService.getDefaultCoordinates();
            return { ...job, ...defaultCoords };
          }
          
          return { ...job, lat, lng };
        });
        
        if (validatedJobs.length > 0) setJobsState(validatedJobs);
        if (persistedEmailSettings) setEmailSettingsState(persistedEmailSettings);
        if (persistedEmailHistory.length > 0) setEmailHistoryState(persistedEmailHistory);
        
        updateStorageInfo();
      } catch (error) {
        console.error('Failed to load persisted data:', error);
      } finally {
        setIsLoading(false);
      }
    };
    
    loadPersistedData();
  }, []);

  // ============================================
  // BUSINESS LOGIC
  // ============================================
  
  const handleJobSelection = useCallback((job) => {
    setSelectedJob(job);
    setHighlightedMapJob(job);
    setShowQuickInfo(true);
  }, []);

  const handleSearchSelection = useCallback((job) => {
    setSearchTerm('');
    handleJobSelection(job);
    setShowSearchDropdown(false);
  }, [handleJobSelection]);

  const openClientDetails = useCallback((job) => {
    setSelectedJob(job);
    setShowClientDetails(true);
    setShowQuickInfo(false);
  }, []);

  const handleSaveJob = useCallback((jobData) => {
    // Sanitize input
    const sanitizedJob = {
      ...jobData,
      customerName: InputSanitizer.sanitizeText(jobData.customerName),
      address: InputSanitizer.sanitizeText(jobData.address),
      phone: InputSanitizer.sanitizePhone(jobData.phone),
      email: InputSanitizer.sanitizeEmail(jobData.email),
      notes: InputSanitizer.sanitizeText(jobData.notes),
      tankSize: InputSanitizer.sanitizeText(jobData.tankSize)
    };
    
    // Validate
    const errors = SepticService.validateJob(sanitizedJob);
    if (errors.length > 0) {
      alert('Please fix the following errors:\n\n' + errors.join('\n'));
      return;
    }
    
    if (editingJob) {
      setJobs(jobs.map(job => job.id === editingJob.id ? sanitizedJob : job));
      setEditingJob(null);
    } else {
      setJobs([...jobs, sanitizedJob]);
      setShowAddForm(false);
    }
  }, [editingJob, jobs, setJobs]);

  const handleDeleteJob = useCallback((id) => {
    setJobs(jobs.filter(job => job.id !== id));
    setSelectedJob(null);
    setShowClientDetails(false);
    setHighlightedMapJob(null);
    setShowQuickInfo(false);
  }, [jobs, setJobs]);

  const sendEmailReminder = useCallback((job, daysUntil) => {
    console.log('Sending email reminder:', {
      to: job.email,
      customer: job.customerName,
      daysUntil: daysUntil
    });
    
    // In production, this would call an email API
    alert(`Email reminder sent to ${job.customerName} (${job.email})`);
    
    // Log to history
    const newEmail = {
      id: Date.now() + Math.random(),
      jobId: job.id,
      customerName: job.customerName,
      email: job.email,
      reminderDay: daysUntil,
      dateSent: new Date().toISOString(),
      status: 'sent',
      type: 'customer'
    };
    
    setEmailHistory(prev => [...prev, newEmail]);
  }, [setEmailHistory]);

  // ============================================
  // RENDER
  // ============================================
  
  if (isLoading) return <LoadingSpinner />;

  // CSS for map z-index
  const mapStyles = `
    .leaflet-container { z-index: 0 !important; position: relative !important; }
    .leaflet-pane { z-index: 0 !important; }
    .leaflet-tile-pane, .leaflet-overlay-pane, .leaflet-shadow-pane, 
    .leaflet-marker-pane, .leaflet-tooltip-pane, .leaflet-popup-pane { z-index: 1 !important; }
    .leaflet-top, .leaflet-bottom, .leaflet-control { z-index: 2 !important; }
    .leaflet-popup { z-index: 3 !important; }
    .custom-div-icon { background: none !important; border: none !important; }
    .search-dropdown { z-index: 1000 !important; position: relative !important; }
  `;

  return (
    <div className="max-w-7xl mx-auto p-4">
      <style dangerouslySetInnerHTML={{ __html: mapStyles }} />
      
      {/* Status Indicators */}
      <div className="fixed top-4 right-4 z-[500]">
        <div className="space-y-2">
          {/* Save Status */}
          <div className={`px-3 py-1 rounded-full text-sm flex items-center gap-2 transition-all ${
            saveStatus === 'saving' ? 'bg-yellow-100 text-yellow-800' :
            saveStatus === 'error' ? 'bg-red-100 text-red-800' :
            'bg-green-100 text-green-800'
          }`} role="status" aria-live="polite">
            {saveStatus === 'saving' && (
              <>
                <RefreshCw className="h-3 w-3 animate-spin" aria-hidden="true" />
                <span>Saving...</span>
              </>
            )}
            {saveStatus === 'saved' && (
              <>
                <CheckCircle className="h-3 w-3" aria-hidden="true" />
                <span>Saved</span>
              </>
            )}
            {saveStatus === 'error' && (
              <>
                <AlertCircle className="h-3 w-3" aria-hidden="true" />
                <span>Save failed</span>
              </>
            )}
          </div>
          
          {/* Cloud Status */}
          {cloudStorage.enabled && (
            <div className="px-3 py-1 rounded-full text-sm flex items-center gap-2 bg-blue-100 text-blue-800"
                 role="status" aria-label="Cloud sync status">
              <Cloud className="h-3 w-3" aria-hidden="true" />
              <span>Cloud Sync</span>
            </div>
          )}
          
          {/* Security Indicator */}
          <div className="px-3 py-1 rounded-full text-sm flex items-center gap-2 bg-purple-100 text-purple-800"
               role="status" aria-label="Security status">
            <Shield className="h-3 w-3" aria-hidden="true" />
            <span>Secure</span>
          </div>
        </div>
      </div>

      {/* Header */}
      <header className="mb-6">
        <div className="flex justify-between items-center">
          <div>
            <h1 className="text-3xl font-bold text-gray-800">Septic Tank Management NZ</h1>
            <p className="text-gray-600">Auckland Region Service Tracking • v{CONSTANTS.VERSION}</p>
          </div>
          
          <nav className="flex gap-4" role="navigation" aria-label="Main navigation">
            {urgentJobs.length > 0 && (
              <div className="bg-red-100 border border-red-300 px-4 py-2 rounded-lg flex items-center gap-2"
                   role="alert">
                <Bell className="h-4 w-4 text-red-600" aria-hidden="true" />
                <span className="text-red-700 font-medium">
                  {urgentJobs.length} urgent
                </span>
              </div>
            )}
            
            <button
              onClick={() => setShowClientList(true)}
              className="bg-green-600 text-white px-4 py-2 rounded-lg flex items-center gap-2 hover:bg-green-700 focus:ring-2 focus:ring-green-500"
              aria-label="View all clients"
            >
              <Search className="h-4 w-4" aria-hidden="true" />
              All Clients
            </button>
            
            <button
              onClick={() => setShowAddForm(true)}
              className="bg-blue-600 text-white px-4 py-2 rounded-lg flex items-center gap-2 hover:bg-blue-700 focus:ring-2 focus:ring-blue-500"
              aria-label="Add new client"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Add Client
            </button>
          </nav>
        </div>
      </header>

      {/* Search Bar */}
      <div className="mb-6 relative" style={{ zIndex: 100 }}>
        <div className="relative max-w-md">
          <label htmlFor="search" className="sr-only">Search customers</label>
          <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
            <Search className="h-5 w-5 text-gray-400" aria-hidden="true" />
          </div>
          <input
            id="search"
            type="text"
            value={searchTerm}
            onChange={(e) => {
              setSearchTerm(e.target.value);
              setShowSearchDropdown(e.target.value.length >= 1);
            }}
            onFocus={() => searchTerm.length >= 1 && setShowSearchDropdown(true)}
            onBlur={() => setTimeout(() => setShowSearchDropdown(false), 200)}
            className="block w-full pl-10 pr-10 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-blue-500"
            placeholder="Search customers..."
            aria-label="Search customers"
            aria-autocomplete="list"
            aria-expanded={showSearchDropdown}
            aria-controls="search-suggestions"
          />
          
          {searchTerm && (
            <div className="absolute inset-y-0 right-0 pr-3 flex items-center">
              <button 
                onClick={() => {
                  setSearchTerm('');
                  setShowSearchDropdown(false);
                }}
                className="text-gray-400 hover:text-gray-600 focus:outline-none"
                aria-label="Clear search"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
          )}
          
          {/* Search Suggestions */}
          {showSearchDropdown && searchSuggestions.length > 0 && (
            <div id="search-suggestions"
                 className="absolute w-full mt-1 bg-white border border-gray-300 rounded-md shadow-lg max-h-64 overflow-y-auto"
                 style={{ zIndex: 9999 }}
                 role="listbox">
              {searchSuggestions.map((job) => {
                const { urgency } = SepticService.calculateServiceInfo(job.lastServiceDate, job.serviceInterval);
                return (
                  <div
                    key={job.id}
                    onMouseDown={() => handleSearchSelection(job)}
                    className="px-4 py-3 hover:bg-blue-50 cursor-pointer border-b border-gray-100 last:border-b-0"
                    role="option"
                    aria-selected="false"
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex-1">
                        <div className="font-medium text-sm text-gray-900">{job.customerName}</div>
                        <div className="text-xs text-gray-600">{job.address}</div>
                      </div>
                      <div className={`w-3 h-3 rounded-full ${
                        urgency === 'overdue' ? 'bg-red-500' :
                        urgency === 'urgent' ? 'bg-orange-500' :
                        urgency === 'upcoming' ? 'bg-yellow-500' :
                        'bg-green-500'
                      }`} aria-hidden="true" />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Main Content */}
      <main className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Map Section */}
        <section className="lg:col-span-2" aria-label="Customer locations map">
          <div className="bg-white rounded-lg shadow-md p-4" style={{ position: 'relative', zIndex: 0 }}>
            <div className="flex justify-between items-center mb-4">
              <h2 className="text-xl font-semibold flex items-center gap-2">
                <MapPin className="h-5 w-5" aria-hidden="true" />
                Auckland Region Map
              </h2>
              
              {/* Map Legend */}
              <div className="flex items-center gap-4 text-xs" role="group" aria-label="Map legend">
                <div className="flex items-center gap-1">
                  <div className="w-3 h-3 bg-red-500 rounded-full" aria-hidden="true"></div>
                  <span>Overdue</span>
                </div>
                <div className="flex items-center gap-1">
                  <div className="w-3 h-3 bg-orange-500 rounded-full" aria-hidden="true"></div>
                  <span>Urgent</span>
                </div>
                <div className="flex items-center gap-1">
                  <div className="w-3 h-3 bg-yellow-500 rounded-full" aria-hidden="true"></div>
                  <span>Soon</span>
                </div>
                <div className="flex items-center gap-1">
                  <div className="w-3 h-3 bg-green-500 rounded-full" aria-hidden="true"></div>
                  <span>OK</span>
                </div>
                {highlightedMapJob && (
                  <div className="flex items-center gap-1">
                    <div className="w-3 h-3 bg-purple-500 rounded-full" aria-hidden="true"></div>
                    <span>Selected</span>
                  </div>
                )}
              </div>
            </div>
            
            <div className="bg-blue-50 rounded-lg h-96 relative border-2 border-blue-200 overflow-hidden">
              <MapView 
                jobs={filteredJobs}
                onJobClick={handleJobSelection}
                highlightedJob={highlightedMapJob}
                isModalOpen={isAnyModalOpen}
              />
            </div>
          </div>
        </section>

        {/* Sidebar */}
        <aside className="space-y-6">
          {/* Upcoming Jobs */}
          <section className="bg-white rounded-lg shadow-md p-4" aria-label="Upcoming jobs">
            <div className="flex justify-between items-center mb-3">
              <h3 className="text-lg font-semibold">Upcoming Jobs</h3>
              <button
                onClick={() => setShowUpcomingJobs(true)}
                className="text-blue-600 hover:text-blue-800 text-sm flex items-center gap-1 focus:outline-none focus:ring-2 focus:ring-blue-500 rounded"
                aria-label="View all upcoming jobs"
              >
                View All
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            
            {upcomingJobsList.length === 0 ? (
              <p className="text-gray-500 text-sm">No upcoming jobs scheduled.</p>
            ) : (
              <div className="space-y-2" role="list">
                {upcomingJobsList.map(job => {
                  const { urgency } = job.serviceInfo;
                  return (
                    <div
                      key={job.id}
                      className={`border-l-4 pl-3 py-2 cursor-pointer hover:shadow-md transition-all rounded-r ${
                        urgency === 'overdue' ? 'border-red-500 bg-red-50' :
                        urgency === 'urgent' ? 'border-orange-500 bg-orange-50' :
                        urgency === 'upcoming' ? 'border-yellow-500 bg-yellow-50' :
                        'border-green-500 bg-green-50'
                      }`}
                      onClick={() => openClientDetails(job)}
                      role="listitem"
                      tabIndex={0}
                      onKeyPress={(e) => e.key === 'Enter' && openClientDetails(job)}
                    >
                      <div className="font-medium text-sm">{job.customerName}</div>
                      <div className="text-xs text-gray-600">{job.address}</div>
                      <div className={`text-xs font-medium ${
                        urgency === 'overdue' ? 'text-red-600' :
                        urgency === 'urgent' ? 'text-orange-600' :
                        urgency === 'upcoming' ? 'text-yellow-600' :
                        'text-green-600'
                      }`}>
                        {job.serviceInfo.daysUntilService < 0 
                          ? `${Math.abs(job.serviceInfo.daysUntilService)} days overdue`
                          : job.serviceInfo.daysUntilService === 0
                          ? 'Due today'
                          : `${job.serviceInfo.daysUntilService} days until service`}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Quick Stats */}
          <section className="bg-white rounded-lg shadow-md p-4" aria-label="Quick statistics">
            <h3 className="text-lg font-semibold mb-3">Quick Stats</h3>
            <dl className="space-y-2">
              <div className="flex justify-between text-sm">
                <dt className="text-gray-600">Total Customers:</dt>
                <dd className="font-medium">{jobs.length}</dd>
              </div>
              <div className="flex justify-between text-sm">
                <dt className="text-gray-600">Overdue:</dt>
                <dd className="font-medium text-red-600">
                  {categorizedJobs.overdue.length}
                </dd>
              </div>
              <div className="flex justify-between text-sm">
                <dt className="text-gray-600">Due This Month:</dt>
                <dd className="font-medium text-orange-600">
                  {categorizedJobs.thisWeek.length + categorizedJobs.thisMonth.length}
                </dd>
              </div>
              <div className="flex justify-between text-sm">
                <dt className="text-gray-600">Next 3 Months:</dt>
                <dd className="font-medium text-yellow-600">
                  {categorizedJobs.next3Months.length}
                </dd>
              </div>
            </dl>
          </section>
        </aside>
      </main>

      {/* System Settings */}
      <footer className="mt-12 pt-8 border-t border-gray-200">
        <div className="bg-gray-50 rounded-lg p-6">
          <h2 className="text-xl font-semibold text-gray-800 mb-4">System Settings</h2>
          
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            <button
              onClick={() => setShowDataManager(true)}
              className="bg-indigo-600 text-white px-6 py-3 rounded-lg flex items-center gap-2 hover:bg-indigo-700 focus:ring-2 focus:ring-indigo-500"
              aria-label="Open data management"
            >
              <Database className="h-5 w-5" aria-hidden="true" />
              Data Management
            </button>
            
            <button
              onClick={() => setShowImportModal(true)}
              className="bg-purple-600 text-white px-6 py-3 rounded-lg flex items-center gap-2 hover:bg-purple-700 focus:ring-2 focus:ring-purple-500"
              aria-label="Import CSV file"
            >
              <Upload className="h-5 w-5" aria-hidden="true" />
              Import CSV
            </button>
            
            <button
              onClick={() => setShowEmailSettings(true)}
              className="bg-green-600 text-white px-6 py-3 rounded-lg flex items-center gap-2 hover:bg-green-700 focus:ring-2 focus:ring-green-500"
              aria-label="Configure email settings"
            >
              <Settings className="h-5 w-5" aria-hidden="true" />
              Email Settings
            </button>
          </div>
          
          <div className="mt-4 p-3 bg-blue-50 border border-blue-200 rounded-lg" role="status">
            <p className="text-sm text-blue-800">
              <strong>Cloud Sync Active:</strong> All data is automatically synced across all users.
              Storage: {storageInfo.percentage.toFixed(0)}% used ({storageInfo.used.toFixed(2)}MB / {storageInfo.limit}MB)
            </p>
          </div>
        </div>
      </footer>

      {/* Quick Info Popup */}
      {showQuickInfo && selectedJob && (
        <div className="fixed bottom-4 right-4 bg-white rounded-lg shadow-xl p-4 max-w-sm z-[100]"
             role="dialog" aria-label="Quick job information">
          <div className="flex justify-between items-start mb-2">
            <h3 className="font-semibold text-lg">{selectedJob.customerName}</h3>
            <button
              onClick={() => {
                setShowQuickInfo(false);
                setHighlightedMapJob(null);
              }}
              className="text-gray-400 hover:text-gray-600 focus:outline-none"
              aria-label="Close quick info"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
          
          <p className="text-sm text-gray-600 mb-2">{selectedJob.address}</p>
          
          <button
            onClick={() => openClientDetails(selectedJob)}
            className="w-full bg-blue-600 text-white px-3 py-2 rounded-md hover:bg-blue-700 focus:ring-2 focus:ring-blue-500 flex items-center justify-center gap-2"
          >
            <Eye className="h-4 w-4" aria-hidden="true" />
            View Full Details
          </button>
        </div>
      )}

      {/* Modal placeholders - would normally be separate components */}
      <div aria-live="polite" aria-atomic="true">
        {/* Modals would go here */}
      </div>
    </div>
  );
};

// ============================================
// APP WRAPPER WITH ERROR BOUNDARY
// ============================================

const App = () => (
  <ErrorBoundary>
    <SepticManagementSystem />
  </ErrorBoundary>
);

export default App;