/**
 * Clinic Staff Attendance — Modular Vanilla JS Frontend
 */
(function () {
  'use strict';

  const SESSION_PASSCODE_KEY = 'clinic_admin_passcode';
  const MEDIAPIPE_VISION_BUNDLE_URL = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs';
  const MEDIAPIPE_WASM_DIR = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm';
  const MEDIAPIPE_FACE_MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite';
  const FACE_DETECTOR_TIMEOUT_MS = 8000;
  const FACE_DETECT_INTERVAL_MS = 200;
  const FACE_MIN_CONFIDENCE = 0.55;
  const FACE_MIN_SIZE_RATIO = 0.14;

  const state = {
    isConfigured: false,
    activeTab: 'attendance',
    config: {
      Clinic_Title: 'Clinic Staff Attendance',
      GPS_Test_Mode: 'ON',
      Clinic_Lat: 23.0225,
      Clinic_Lng: 72.5714,
      Allowed_Radius_Meters: 100,
      Selfie_Required: 'YES',
      Shift_Start: '10:00',
      Shift_End: '19:00',
      Grace_Minutes: 15,
      Server_Date_IST: '',
      Server_Time_IST: ''
    },
    staff: [],
    todayStatus: {},
    serverClockOffsetMs: 0,
    gps: {
      status: 'pending', // 'pending' | 'ready' | 'error'
      lat: null,
      lng: null,
      accuracy: null,
      distanceMeters: null,
      error: ''
    },
    camera: {
      stream: null,
      selfieBase64: '',
      sizeKb: 0
    },
    faceDetector: {
      instance: null,
      initPromise: null,
      status: 'idle', // 'idle' | 'loading' | 'ready' | 'fallback'
      delegateUsed: '',
      timerId: null,
      lastTimestampMs: 0,
      gate: {
        canCapture: false,
        code: 'idle',
        message: ''
      }
    },
    selectedPunchStaffId: '',
    isSubmittingPunch: false,
    adminPasscode: sessionStorage.getItem(SESSION_PASSCODE_KEY) || '',
    payrollRows: [],
    payrollMonth: ''
  };

  /* ==========================================================================
   * DOM REFERENCES
   * ========================================================================== */
  const el = {
    headerClinicTitle: document.getElementById('headerClinicTitle'),
    headerIstClock: document.getElementById('headerIstClock'),
    gpsTestModeBadge: document.getElementById('gpsTestModeBadge'),
    refreshAppBtn: document.getElementById('refreshAppBtn'),
    setupBanner: document.getElementById('setupBanner'),
    globalErrorBanner: document.getElementById('globalErrorBanner'),
    globalErrorText: document.getElementById('globalErrorText'),
    retryInitBtn: document.getElementById('retryInitBtn'),

    navTabBtns: document.querySelectorAll('.nav-tab-btn'),
    tabPanels: document.querySelectorAll('.tab-panel'),

    // Tab 1: Attendance
    shiftInfoPill: document.getElementById('shiftInfoPill'),
    staffSearchInput: document.getElementById('staffSearchInput'),
    punchStaffSelect: document.getElementById('punchStaffSelect'),
    staffTodayStatusBox: document.getElementById('staffTodayStatusBox'),
    staffTodayStatusText: document.getElementById('staffTodayStatusText'),
    staffTodayStatusPill: document.getElementById('staffTodayStatusPill'),
    staffPinContainer: document.getElementById('staffPinContainer'),
    staffPinInput: document.getElementById('staffPinInput'),

    refreshGpsBtn: document.getElementById('refreshGpsBtn'),
    gpsStatusCard: document.getElementById('gpsStatusCard'),
    gpsDistanceText: document.getElementById('gpsDistanceText'),
    gpsCoordsText: document.getElementById('gpsCoordsText'),
    gpsStatusBadge: document.getElementById('gpsStatusBadge'),

    selfieStatusBadge: document.getElementById('selfieStatusBadge'),
    cameraFallbackBox: document.getElementById('cameraFallbackBox'),
    detectorFallbackBanner: document.getElementById('detectorFallbackBanner'),
    retryDetectorBtn: document.getElementById('retryDetectorBtn'),
    cameraPlaceholder: document.getElementById('cameraPlaceholder'),
    cameraPlaceholderText: document.getElementById('cameraPlaceholderText'),
    cameraHelperMsg: document.getElementById('cameraHelperMsg'),
    selfieVideo: document.getElementById('selfieVideo'),
    faceOverlayCanvas: document.getElementById('faceOverlayCanvas'),
    faceStatusOverlay: document.getElementById('faceStatusOverlay'),
    faceStatusPill: document.getElementById('faceStatusPill'),
    selfiePreviewImg: document.getElementById('selfiePreviewImg'),
    selfieCanvas: document.getElementById('selfieCanvas'),
    startCameraBtn: document.getElementById('startCameraBtn'),
    captureSelfieBtn: document.getElementById('captureSelfieBtn'),
    retakeSelfieBtn: document.getElementById('retakeSelfieBtn'),

    punchBlockReason: document.getElementById('punchBlockReason'),
    punchSubmitBtn: document.getElementById('punchSubmitBtn'),
    punchSubmitSpinner: document.getElementById('punchSubmitSpinner'),
    punchSubmitLabel: document.getElementById('punchSubmitLabel'),
    punchConfirmationCard: document.getElementById('punchConfirmationCard'),
    punchConfirmTitle: document.getElementById('punchConfirmTitle'),
    punchConfirmDetails: document.getElementById('punchConfirmDetails'),

    // Tab 2: Leave Request
    leaveForm: document.getElementById('leaveForm'),
    leaveStaffSelect: document.getElementById('leaveStaffSelect'),
    leaveTypeSelect: document.getElementById('leaveTypeSelect'),
    leaveFromDate: document.getElementById('leaveFromDate'),
    leaveToDate: document.getElementById('leaveToDate'),
    leaveReasonInput: document.getElementById('leaveReasonInput'),
    leaveSubmitBtn: document.getElementById('leaveSubmitBtn'),
    leaveSubmitSpinner: document.getElementById('leaveSubmitSpinner'),
    leaveFeedbackMsg: document.getElementById('leaveFeedbackMsg'),
    refreshLeavesBtn: document.getElementById('refreshLeavesBtn'),
    staffLeavesList: document.getElementById('staffLeavesList'),

    // Tab 3: Admin Panel
    adminLoginCard: document.getElementById('adminLoginCard'),
    adminLoginForm: document.getElementById('adminLoginForm'),
    adminPasscodeInput: document.getElementById('adminPasscodeInput'),
    adminLoginError: document.getElementById('adminLoginError'),
    adminLoginBtn: document.getElementById('adminLoginBtn'),
    adminLoginSpinner: document.getElementById('adminLoginSpinner'),
    adminDashboard: document.getElementById('adminDashboard'),
    adminDashboardDate: document.getElementById('adminDashboardDate'),
    adminActionFeedback: document.getElementById('adminActionFeedback'),
    adminRefreshBtn: document.getElementById('adminRefreshBtn'),
    adminLogoutBtn: document.getElementById('adminLogoutBtn'),

    kpiPresent: document.getElementById('kpiPresent'),
    kpiLate: document.getElementById('kpiLate'),
    kpiNotIn: document.getElementById('kpiNotIn'),
    kpiMissedOut: document.getElementById('kpiMissedOut'),
    adminTodayStaffContainer: document.getElementById('adminTodayStaffContainer'),

    pendingLeaveCountBadge: document.getElementById('pendingLeaveCountBadge'),
    adminPendingLeavesContainer: document.getElementById('adminPendingLeavesContainer'),

    overrideForm: document.getElementById('overrideForm'),
    overrideStaffSelect: document.getElementById('overrideStaffSelect'),
    overrideDateInput: document.getElementById('overrideDateInput'),
    overrideInTime: document.getElementById('overrideInTime'),
    overrideOutTime: document.getElementById('overrideOutTime'),
    overrideNoteInput: document.getElementById('overrideNoteInput'),
    overrideSubmitBtn: document.getElementById('overrideSubmitBtn'),
    overrideFeedback: document.getElementById('overrideFeedback'),

    payrollMonthInput: document.getElementById('payrollMonthInput'),
    loadPayrollBtn: document.getElementById('loadPayrollBtn'),
    downloadCsvBtn: document.getElementById('downloadCsvBtn'),
    payrollTableBody: document.getElementById('payrollTableBody'),

    settingGpsTestModeToggle: document.getElementById('settingGpsTestModeToggle'),
    currentClinicCoordsDisplay: document.getElementById('currentClinicCoordsDisplay'),
    setClinicGpsHereBtn: document.getElementById('setClinicGpsHereBtn'),
    settingsForm: document.getElementById('settingsForm'),
    setClinicTitle: document.getElementById('setClinicTitle'),
    setAdminEmail: document.getElementById('setAdminEmail'),
    setAllowedRadius: document.getElementById('setAllowedRadius'),
    setGraceMinutes: document.getElementById('setGraceMinutes'),
    setShiftStart: document.getElementById('setShiftStart'),
    setShiftEnd: document.getElementById('setShiftEnd'),
    setClinicLat: document.getElementById('setClinicLat'),
    setClinicLng: document.getElementById('setClinicLng'),
    saveSettingsBtn: document.getElementById('saveSettingsBtn'),
    settingsFeedback: document.getElementById('settingsFeedback'),

    addStaffForm: document.getElementById('addStaffForm'),
    newStaffName: document.getElementById('newStaffName'),
    newStaffRole: document.getElementById('newStaffRole'),
    newStaffPhone: document.getElementById('newStaffPhone'),
    newStaffShift: document.getElementById('newStaffShift'),
    newStaffPin: document.getElementById('newStaffPin'),
    addStaffBtn: document.getElementById('addStaffBtn'),
    addStaffFeedback: document.getElementById('addStaffFeedback')
  };

  /* ==========================================================================
   * API CLIENT (CORS-SAFE FOR GOOGLE APPS SCRIPT)
   * ========================================================================== */
  function getApiUrl() {
    const raw = typeof APPS_SCRIPT_URL !== 'undefined' ? String(APPS_SCRIPT_URL).trim() : '';
    if (!raw || raw.indexOf('YOUR_') !== -1 || !/^https:\/\/script\.google\.com\//i.test(raw)) {
      return '';
    }
    return raw;
  }

  async function apiGet(params) {
    const baseUrl = getApiUrl();
    if (!baseUrl) {
      throw new Error('Backend URL is not configured in config.js');
    }
    const qs = new URLSearchParams(params).toString();
    const sep = baseUrl.indexOf('?') === -1 ? '?' : '&';
    const res = await fetch(baseUrl + sep + qs, {
      method: 'GET',
      redirect: 'follow'
    });
    if (!res.ok) {
      throw new Error('Server returned HTTP ' + res.status);
    }
    const data = await res.json();
    if (!data || data.ok === false) {
      throw new Error((data && data.error) || 'Request failed');
    }
    return data;
  }

  async function apiPost(payload) {
    const baseUrl = getApiUrl();
    if (!baseUrl) {
      throw new Error('Backend URL is not configured in config.js');
    }
    // Critical: text/plain avoids CORS OPTIONS preflight failure on Google Apps Script
    const res = await fetch(baseUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'text/plain;charset=utf-8'
      },
      body: JSON.stringify(payload),
      redirect: 'follow'
    });
    if (!res.ok) {
      throw new Error('Server returned HTTP ' + res.status);
    }
    const data = await res.json();
    if (!data || data.ok === false) {
      throw new Error((data && data.error) || 'Action failed');
    }
    return data;
  }

  /* ==========================================================================
   * INITIALIZATION & IST CLOCK
   * ========================================================================== */
  async function bootstrap() {
    bindEvents();
    startIstClock();

    const apiUrl = getApiUrl();
    state.isConfigured = Boolean(apiUrl);

    if (!state.isConfigured) {
      el.setupBanner.classList.remove('hidden');
      setDefaultDatesFromIst(getCurrentIstDateStr());
      updateUiFromConfig();
      requestGpsLocation();
      updateCameraControlsState();
      updatePunchButtonState();
      return;
    }

    el.setupBanner.classList.add('hidden');
    await loadInitData();
    requestGpsLocation();
  }

  async function loadInitData() {
    el.globalErrorBanner.classList.add('hidden');
    try {
      const data = await apiGet({ action: 'init' });
      state.config = Object.assign({}, state.config, data.config || {});
      state.staff = Array.isArray(data.staff) ? data.staff : [];
      state.todayStatus = data.today_status || {};

      syncServerIstClock(state.config.Server_Date_IST, state.config.Server_Time_IST);
      updateUiFromConfig();
      populateStaffDropdowns();
      setDefaultDatesFromIst(state.config.Server_Date_IST || getCurrentIstDateStr());
      recalculateGpsDistance();
      handlePunchStaffSelectionChange();
    } catch (err) {
      el.globalErrorText.textContent = 'Could not connect to clinic attendance server: ' + err.message;
      el.globalErrorBanner.classList.remove('hidden');
    }
  }

  function syncServerIstClock(dateStr, timeStr) {
    if (!dateStr || !timeStr) {
      return;
    }
    // Parse YYYY-MM-DD HH:MM:SS as IST (+05:30)
    const serverEpoch = Date.parse(dateStr + 'T' + timeStr + '+05:30');
    if (!isNaN(serverEpoch)) {
      state.serverClockOffsetMs = serverEpoch - Date.now();
    }
  }

  function getIstNowDate() {
    return new Date(Date.now() + state.serverClockOffsetMs);
  }

  function getCurrentIstDateStr() {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).formatToParts(getIstNowDate());
    const map = {};
    parts.forEach(function (p) {
      map[p.type] = p.value;
    });
    return map.year + '-' + map.month + '-' + map.day;
  }

  function startIstClock() {
    const render = function () {
      const now = getIstNowDate();
      const formatted = new Intl.DateTimeFormat('en-IN', {
        timeZone: 'Asia/Kolkata',
        weekday: 'short',
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: true
      }).format(now);
      el.headerIstClock.textContent = formatted + ' IST';
    };
    render();
    setInterval(render, 1000);
  }

  function updateUiFromConfig() {
    const title = String(state.config.Clinic_Title || '').trim() || 'Clinic Staff Attendance';
    document.title = title;
    el.headerClinicTitle.textContent = title;

    const isTestMode = String(state.config.GPS_Test_Mode || 'ON').toUpperCase() === 'ON';
    el.gpsTestModeBadge.classList.toggle('hidden', !isTestMode);

    el.shiftInfoPill.textContent =
      'Shift: ' + (state.config.Shift_Start || '--:--') + ' – ' + (state.config.Shift_End || '--:--');
  }

  function setDefaultDatesFromIst(todayIst) {
    if (!todayIst) {
      return;
    }
    if (!el.leaveFromDate.value) {
      el.leaveFromDate.value = todayIst;
    }
    if (!el.leaveToDate.value) {
      el.leaveToDate.value = todayIst;
    }
    el.leaveToDate.min = el.leaveFromDate.value || todayIst;
    if (!el.overrideDateInput.value) {
      el.overrideDateInput.value = todayIst;
    }
    if (!el.payrollMonthInput.value) {
      el.payrollMonthInput.value = todayIst.slice(0, 7);
    }
  }

  /* ==========================================================================
   * STAFF DROPDOWNS & TODAY STATUS
   * ========================================================================== */
  function populateStaffDropdowns() {
    const prevPunch = el.punchStaffSelect.value;
    const prevLeave = el.leaveStaffSelect.value;
    const prevOverride = el.overrideStaffSelect.value;

    renderPunchStaffOptions(el.staffSearchInput.value);

    const fillSelect = function (selectEl, placeholder, prevValue) {
      selectEl.innerHTML = '<option value="">' + escapeHtml(placeholder) + '</option>';
      state.staff.forEach(function (s) {
        const opt = document.createElement('option');
        opt.value = s.Staff_ID;
        opt.textContent = s.Name + ' (' + s.Staff_ID + (s.Role ? ' • ' + s.Role : '') + ')';
        selectEl.appendChild(opt);
      });
      if (prevValue) {
        selectEl.value = prevValue;
      }
    };

    if (prevPunch) {
      el.punchStaffSelect.value = prevPunch;
    }
    fillSelect(el.leaveStaffSelect, '-- Choose your name --', prevLeave);
    fillSelect(el.overrideStaffSelect, '-- Select staff --', prevOverride);
  }

  function renderPunchStaffOptions(query) {
    const q = String(query || '').trim().toLowerCase();
    const prevValue = el.punchStaffSelect.value;
    el.punchStaffSelect.innerHTML = '<option value="">-- Choose your name --</option>';

    const filtered = state.staff.filter(function (s) {
      if (!q) {
        return true;
      }
      return (
        s.Name.toLowerCase().indexOf(q) !== -1 ||
        s.Staff_ID.toLowerCase().indexOf(q) !== -1 ||
        String(s.Role || '').toLowerCase().indexOf(q) !== -1
      );
    });

    filtered.forEach(function (s) {
      const opt = document.createElement('option');
      opt.value = s.Staff_ID;
      opt.textContent = s.Name + ' (' + s.Staff_ID + (s.Role ? ' • ' + s.Role : '') + ')';
      el.punchStaffSelect.appendChild(opt);
    });

    if (prevValue && filtered.some(function (s) { return s.Staff_ID === prevValue; })) {
      el.punchStaffSelect.value = prevValue;
    } else if (filtered.length === 1 && q) {
      el.punchStaffSelect.value = filtered[0].Staff_ID;
    }
  }

  function getSelectedPunchStaff() {
    const id = el.punchStaffSelect.value;
    return state.staff.find(function (s) {
      return s.Staff_ID === id;
    }) || null;
  }

  function handlePunchStaffSelectionChange() {
    const currentId = el.punchStaffSelect.value;
    if (currentId !== state.selectedPunchStaffId) {
      state.selectedPunchStaffId = currentId;
      el.cameraFallbackBox.classList.add('hidden');
      el.staffPinInput.value = '';
      clearCapturedSelfie();
    } else {
      const staff = getSelectedPunchStaff();
      const st = staff ? (state.todayStatus[staff.Staff_ID] || { status: 'not_in' }) : null;
      if (!staff || st.status === 'out') {
        clearCapturedSelfie();
      }
    }
    updateSelectedStaffStatus();
    updateCameraControlsState();
    updatePunchButtonState();
  }

  function updateSelectedStaffStatus() {
    const staff = getSelectedPunchStaff();
    if (!staff) {
      el.staffTodayStatusBox.classList.add('hidden');
      el.staffPinContainer.classList.add('hidden');
      el.staffPinInput.value = '';
      return;
    }

    el.staffPinContainer.classList.toggle('hidden', !staff.Has_PIN);
    if (!staff.Has_PIN) {
      el.staffPinInput.value = '';
    }

    const st = state.todayStatus[staff.Staff_ID] || { status: 'not_in' };
    el.staffTodayStatusBox.classList.remove('hidden', 'bg-slate-50', 'border-slate-200', 'bg-teal-50', 'border-teal-200', 'bg-emerald-50', 'border-emerald-200');
    el.staffTodayStatusPill.className = 'px-3 py-1 rounded-full text-xs font-bold shrink-0';

    if (st.status === 'not_in') {
      el.staffTodayStatusBox.classList.add('bg-slate-50', 'border-slate-200');
      el.staffTodayStatusText.textContent = 'Not Punched In yet today';
      el.staffTodayStatusPill.textContent = 'Not Punched In';
      el.staffTodayStatusPill.classList.add('bg-slate-200', 'text-slate-700');
    } else if (st.status === 'in') {
      el.staffTodayStatusBox.classList.add('bg-teal-50', 'border-teal-200');
      el.staffTodayStatusText.textContent = 'Punched In at ' + st.in_time + ' IST';
      el.staffTodayStatusPill.textContent = 'Punched In at ' + st.in_time;
      el.staffTodayStatusPill.classList.add('bg-teal-700', 'text-white');
    } else {
      el.staffTodayStatusBox.classList.add('bg-emerald-50', 'border-emerald-200');
      el.staffTodayStatusText.textContent = 'In: ' + st.in_time + ' IST • Out: ' + st.out_time + ' IST (' + (st.day_status || 'Done') + ')';
      el.staffTodayStatusPill.textContent = 'Completed for Today';
      el.staffTodayStatusPill.classList.add('bg-emerald-600', 'text-white');
    }
  }

  /* ==========================================================================
   * GPS HAVERSINE CHECK
   * ========================================================================== */
  function requestGpsLocation() {
    if (!navigator.geolocation) {
      state.gps = {
        status: 'error',
        lat: null,
        lng: null,
        accuracy: null,
        distanceMeters: null,
        error: 'GPS / Geolocation is not supported by this browser.'
      };
      renderGpsCard();
      updatePunchButtonState();
      return;
    }

    state.gps.status = 'pending';
    state.gps.error = '';
    el.gpsDistanceText.textContent = 'Fetching high-accuracy GPS...';
    el.gpsCoordsText.textContent = 'Please allow location permission if prompted';
    el.gpsStatusBadge.textContent = 'Checking';
    el.gpsStatusBadge.className = 'px-2.5 py-1 rounded-full text-xs font-bold bg-slate-200 text-slate-700 shrink-0';

    navigator.geolocation.getCurrentPosition(
      function (pos) {
        state.gps.status = 'ready';
        state.gps.lat = pos.coords.latitude;
        state.gps.lng = pos.coords.longitude;
        state.gps.accuracy = Math.round(pos.coords.accuracy || 0);
        recalculateGpsDistance();
        updatePunchButtonState();
      },
      function (err) {
        state.gps.status = 'error';
        state.gps.lat = null;
        state.gps.lng = null;
        state.gps.distanceMeters = null;
        if (err.code === 1) {
          state.gps.error = 'Location permission denied. Enable GPS access and tap Refresh GPS.';
        } else if (err.code === 2) {
          state.gps.error = 'Location unavailable. Turn on device GPS and tap Refresh GPS.';
        } else {
          state.gps.error = 'GPS request timed out. Tap Refresh GPS to try again.';
        }
        renderGpsCard();
        updatePunchButtonState();
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
    );
  }

  function recalculateGpsDistance() {
    if (state.gps.status !== 'ready' || state.gps.lat === null || state.gps.lng === null) {
      renderGpsCard();
      return;
    }
    state.gps.distanceMeters = Math.round(
      haversineMeters(
        state.gps.lat,
        state.gps.lng,
        Number(state.config.Clinic_Lat || 0),
        Number(state.config.Clinic_Lng || 0)
      )
    );
    renderGpsCard();
  }

  function renderGpsCard() {
    el.gpsStatusCard.className = 'rounded-xl border p-3.5 flex items-center justify-between gap-3';
    el.gpsStatusBadge.className = 'px-2.5 py-1 rounded-full text-xs font-bold shrink-0';

    if (state.gps.status === 'pending') {
      el.gpsStatusCard.classList.add('border-slate-200', 'bg-slate-50');
      el.gpsStatusBadge.classList.add('bg-slate-200', 'text-slate-700');
      el.gpsStatusBadge.textContent = 'Pending';
      return;
    }

    if (state.gps.status === 'error') {
      el.gpsStatusCard.classList.add('border-rose-200', 'bg-rose-50');
      el.gpsDistanceText.textContent = state.gps.error;
      el.gpsCoordsText.textContent = 'GPS required for attendance verification';
      el.gpsStatusBadge.classList.add('bg-rose-600', 'text-white');
      el.gpsStatusBadge.textContent = 'GPS Error';
      return;
    }

    const dist = state.gps.distanceMeters;
    const allowed = Number(state.config.Allowed_Radius_Meters || 100);
    const isTestMode = String(state.config.GPS_Test_Mode || 'ON').toUpperCase() === 'ON';
    const inRange = dist <= allowed;

    el.gpsDistanceText.textContent = dist + 'm from clinic (allowed: ' + allowed + 'm)';
    el.gpsCoordsText.textContent =
      state.gps.lat.toFixed(5) + ', ' + state.gps.lng.toFixed(5) + ' (±' + state.gps.accuracy + 'm)';

    if (inRange) {
      el.gpsStatusCard.classList.add('border-emerald-200', 'bg-emerald-50');
      el.gpsStatusBadge.classList.add('bg-emerald-600', 'text-white');
      el.gpsStatusBadge.textContent = 'Within Range';
    } else if (isTestMode) {
      el.gpsStatusCard.classList.add('border-amber-200', 'bg-amber-50');
      el.gpsStatusBadge.classList.add('bg-amber-500', 'text-amber-950');
      el.gpsStatusBadge.textContent = 'Out of Range (Test Mode)';
    } else {
      el.gpsStatusCard.classList.add('border-rose-200', 'bg-rose-50');
      el.gpsStatusBadge.classList.add('bg-rose-600', 'text-white');
      el.gpsStatusBadge.textContent = 'Out of Range';
    }
  }

  function haversineMeters(lat1, lon1, lat2, lon2) {
    const R = 6371000;
    const toRad = function (deg) {
      return (deg * Math.PI) / 180;
    };
    const dLat = toRad(lat2 - lat1);
    const dLon = toRad(lon2 - lon1);
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
  }

  /* ==========================================================================
   * LIVE CAMERA SELFIE & COMPRESSION (NO GALLERY UPLOAD)
   * ========================================================================== */
  function getCameraEligibility() {
    const staff = getSelectedPunchStaff();
    if (!staff) {
      return { allowed: false, reason: 'Select your name first to open camera.' };
    }
    const st = state.todayStatus[staff.Staff_ID] || { status: 'not_in' };
    if (st.status === 'out') {
      return { allowed: false, reason: 'Attendance already completed for today.' };
    }
    if (state.isSubmittingPunch) {
      return { allowed: false, reason: 'Submitting attendance...' };
    }
    return { allowed: true, reason: '' };
  }

  function updateCameraControlsState() {
    const elig = getCameraEligibility();
    const hasCaptured = Boolean(state.camera.selfieBase64);
    const hasStream = Boolean(state.camera.stream);

    if (!elig.allowed) {
      if (el.cameraPlaceholderText) {
        el.cameraPlaceholderText.textContent = elig.reason;
      }
      el.cameraHelperMsg.textContent = elig.reason;
      el.cameraHelperMsg.classList.remove('hidden');
      el.startCameraBtn.disabled = true;
      el.captureSelfieBtn.disabled = true;
      el.retakeSelfieBtn.disabled = true;
      return;
    }

    if (el.cameraPlaceholderText) {
      el.cameraPlaceholderText.textContent = 'Tap Start Camera below to take a live selfie.';
    }
    el.cameraHelperMsg.classList.add('hidden');

    if (hasCaptured) {
      el.startCameraBtn.disabled = true;
      el.captureSelfieBtn.disabled = true;
      el.retakeSelfieBtn.disabled = false;
    } else if (hasStream) {
      const canCaptureFace =
        state.faceDetector.status === 'fallback' ||
        (state.faceDetector.status === 'ready' && state.faceDetector.gate.canCapture);
      el.startCameraBtn.disabled = true;
      el.captureSelfieBtn.disabled = !canCaptureFace;
      el.retakeSelfieBtn.disabled = true;
    } else {
      el.startCameraBtn.disabled = false;
      el.captureSelfieBtn.disabled = true;
      el.retakeSelfieBtn.disabled = true;
    }
  }

  function evaluateFaceDetections(detections, videoWidth, videoHeight) {
    const list = Array.isArray(detections) ? detections : [];
    if (list.length === 0) {
      return {
        valid: false,
        code: 'no_face',
        tone: 'rose',
        message: 'No face detected — look at the camera in good light (lower mask if wearing one).',
        box: null
      };
    }
    if (list.length >= 2) {
      return {
        valid: false,
        code: 'multiple_faces',
        tone: 'rose',
        message: 'Multiple faces detected — only 1 person allowed in frame.',
        box: null
      };
    }
    const det = list[0];
    const box = det && det.boundingBox ? det.boundingBox : null;
    if (
      !box ||
      !videoWidth ||
      !videoHeight ||
      box.width < videoWidth * FACE_MIN_SIZE_RATIO ||
      box.height < videoHeight * FACE_MIN_SIZE_RATIO
    ) {
      return {
        valid: false,
        code: 'too_small',
        tone: 'amber',
        message: 'Move slightly closer to the camera.',
        box: box
      };
    }
    return {
      valid: true,
      code: 'valid',
      tone: 'emerald',
      message: 'Face detected \u2713 Ready to capture',
      box: box
    };
  }

  function setFaceStatusOverlay(tone, message) {
    if (!message) {
      el.faceStatusOverlay.classList.add('hidden');
      return;
    }
    let palette = 'bg-slate-900/85 text-white border border-slate-600';
    if (tone === 'emerald') {
      palette = 'bg-emerald-600/90 text-white border border-emerald-300/60';
    } else if (tone === 'amber') {
      palette = 'bg-amber-500/95 text-amber-950 border border-amber-200';
    } else if (tone === 'rose') {
      palette = 'bg-rose-600/90 text-white border border-rose-300/60';
    }
    el.faceStatusPill.className = 'px-3 py-1 rounded-full text-[11px] font-bold shadow-md text-center max-w-full ' + palette;
    el.faceStatusPill.textContent = message;
    el.faceStatusOverlay.classList.remove('hidden');
  }

  function clearFaceOverlay() {
    if (el.faceOverlayCanvas) {
      const ctx = el.faceOverlayCanvas.getContext('2d');
      if (ctx && el.faceOverlayCanvas.width && el.faceOverlayCanvas.height) {
        ctx.clearRect(0, 0, el.faceOverlayCanvas.width, el.faceOverlayCanvas.height);
      }
      el.faceOverlayCanvas.classList.add('hidden');
    }
    if (el.faceStatusOverlay) {
      el.faceStatusOverlay.classList.add('hidden');
    }
  }

  function drawFaceOverlayBox(box, videoWidth, videoHeight) {
    if (!el.faceOverlayCanvas || !el.selfieVideo) {
      return;
    }
    const dispW = el.selfieVideo.clientWidth || 0;
    const dispH = el.selfieVideo.clientHeight || 0;
    if (!dispW || !dispH || !videoWidth || !videoHeight || !box) {
      clearFaceOverlay();
      return;
    }

    if (el.faceOverlayCanvas.width !== dispW || el.faceOverlayCanvas.height !== dispH) {
      el.faceOverlayCanvas.width = dispW;
      el.faceOverlayCanvas.height = dispH;
    }
    el.faceOverlayCanvas.classList.remove('hidden');

    const ctx = el.faceOverlayCanvas.getContext('2d');
    ctx.clearRect(0, 0, dispW, dispH);

    // Match CSS object-cover mapping onto the visible preview container
    const scale = Math.max(dispW / videoWidth, dispH / videoHeight);
    const offsetX = (dispW - videoWidth * scale) / 2;
    const offsetY = (dispH - videoHeight * scale) / 2;

    const x = box.originX * scale + offsetX;
    const y = box.originY * scale + offsetY;
    const w = box.width * scale;
    const h = box.height * scale;

    ctx.save();
    ctx.strokeStyle = '#34d399';
    ctx.lineWidth = 2.5;
    ctx.fillStyle = 'rgba(16, 185, 129, 0.08)';
    if (typeof ctx.roundRect === 'function') {
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, 10);
      ctx.fill();
      ctx.stroke();
    } else {
      ctx.fillRect(x, y, w, h);
      ctx.strokeRect(x, y, w, h);
    }
    ctx.restore();
  }

  async function initFaceDetector(forceRetry) {
    if (state.faceDetector.instance && !forceRetry) {
      state.faceDetector.status = 'ready';
      el.detectorFallbackBanner.classList.add('hidden');
      return state.faceDetector.instance;
    }
    if (state.faceDetector.initPromise && !forceRetry) {
      return state.faceDetector.initPromise;
    }

    state.faceDetector.status = 'loading';
    state.faceDetector.gate = { canCapture: false, code: 'loading', message: 'Loading face detector...' };
    el.detectorFallbackBanner.classList.add('hidden');
    if (state.camera.stream) {
      setFaceStatusOverlay('slate', 'Loading face detector...');
    }
    updateCameraControlsState();

    let timedOut = false;
    const loadTask = (async function () {
      const visionMod = await import(MEDIAPIPE_VISION_BUNDLE_URL);
      const filesetResolver = await visionMod.FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_DIR);

      const createWithDelegate = function (delegate) {
        return visionMod.FaceDetector.createFromOptions(filesetResolver, {
          baseOptions: {
            modelAssetPath: MEDIAPIPE_FACE_MODEL_URL,
            delegate: delegate
          },
          runningMode: 'VIDEO',
          minDetectionConfidence: FACE_MIN_CONFIDENCE
        });
      };

      let detector = null;
      let delegateUsed = 'GPU';
      try {
        detector = await createWithDelegate('GPU');
      } catch (gpuErr) {
        delegateUsed = 'CPU';
        detector = await createWithDelegate('CPU');
      }

      state.faceDetector.instance = detector;
      state.faceDetector.delegateUsed = delegateUsed;
      if (!timedOut) {
        state.faceDetector.status = 'ready';
        el.detectorFallbackBanner.classList.add('hidden');
      }
      return detector;
    })();

    state.faceDetector.initPromise = loadTask;

    let timeoutId = null;
    const timeoutPromise = new Promise(function (_, reject) {
      timeoutId = setTimeout(function () {
        timedOut = true;
        reject(new Error('Face detector load timed out after ' + (FACE_DETECTOR_TIMEOUT_MS / 1000) + 's'));
      }, FACE_DETECTOR_TIMEOUT_MS);
    });

    try {
      const instance = await Promise.race([loadTask, timeoutPromise]);
      clearTimeout(timeoutId);
      updateCameraControlsState();
      return instance;
    } catch (err) {
      clearTimeout(timeoutId);
      state.faceDetector.initPromise = null;
      if (!state.faceDetector.instance) {
        state.faceDetector.status = 'fallback';
        state.faceDetector.gate = { canCapture: true, code: 'fallback', message: '' };
        el.detectorFallbackBanner.classList.remove('hidden');
        if (state.camera.stream) {
          clearFaceOverlay();
        }
      }
      updateCameraControlsState();
      return null;
    }
  }

  function stopFaceDetectionLoop() {
    if (state.faceDetector.timerId !== null) {
      clearTimeout(state.faceDetector.timerId);
      state.faceDetector.timerId = null;
    }
    state.faceDetector.gate = {
      canCapture: state.faceDetector.status === 'fallback',
      code: 'idle',
      message: ''
    };
    clearFaceOverlay();
  }

  function startFaceDetectionLoop() {
    stopFaceDetectionLoop();
    if (!state.camera.stream || state.faceDetector.status !== 'ready' || !state.faceDetector.instance) {
      return;
    }

    const tick = function () {
      if (
        !state.camera.stream ||
        state.activeTab !== 'attendance' ||
        document.hidden ||
        !getCameraEligibility().allowed ||
        state.faceDetector.status !== 'ready' ||
        !state.faceDetector.instance
      ) {
        stopFaceDetectionLoop();
        updateCameraControlsState();
        return;
      }

      const video = el.selfieVideo;
      if (video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0) {
        try {
          const nowMs = Math.floor(performance.now());
          const ts = nowMs > state.faceDetector.lastTimestampMs ? nowMs : state.faceDetector.lastTimestampMs + 1;
          state.faceDetector.lastTimestampMs = ts;

          const result = state.faceDetector.instance.detectForVideo(video, ts);
          const evalRes = evaluateFaceDetections(
            result && result.detections,
            video.videoWidth,
            video.videoHeight
          );

          state.faceDetector.gate = {
            canCapture: evalRes.valid,
            code: evalRes.code,
            message: evalRes.message
          };

          if (evalRes.valid && evalRes.box) {
            drawFaceOverlayBox(evalRes.box, video.videoWidth, video.videoHeight);
          } else if (el.faceOverlayCanvas) {
            const ctx = el.faceOverlayCanvas.getContext('2d');
            if (ctx && el.faceOverlayCanvas.width && el.faceOverlayCanvas.height) {
              ctx.clearRect(0, 0, el.faceOverlayCanvas.width, el.faceOverlayCanvas.height);
            }
          }
          setFaceStatusOverlay(evalRes.tone, evalRes.message);
          updateCameraControlsState();
        } catch (detectErr) {
          // Guard transient frame errors without breaking the camera loop
        }
      }

      state.faceDetector.timerId = setTimeout(tick, FACE_DETECT_INTERVAL_MS);
    };

    tick();
  }

  async function startCamera() {
    el.cameraFallbackBox.classList.add('hidden');

    const elig = getCameraEligibility();
    if (!elig.allowed) {
      showCameraFallback(elig.reason);
      updateCameraControlsState();
      return;
    }

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      showCameraFallback(
        'Live camera is not supported on this browser or insecure connection. Use HTTPS (Vercel) or localhost on a device with a front camera.'
      );
      return;
    }

    stopCameraStream();

    // Start lazy loading MediaPipe FaceDetector in parallel with camera stream startup
    const detectorPromise = initFaceDetector(false);

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false
      });

      // Guard if staff changed or logged out while permission prompt was open
      if (!getCameraEligibility().allowed || state.activeTab !== 'attendance') {
        stream.getTracks().forEach(function (t) { t.stop(); });
        stopFaceDetectionLoop();
        updateCameraControlsState();
        return;
      }

      state.camera.stream = stream;
      el.selfieVideo.srcObject = stream;
      await el.selfieVideo.play();

      el.cameraPlaceholder.classList.add('hidden');
      el.selfiePreviewImg.classList.add('hidden');
      el.selfieVideo.classList.remove('hidden');

      if (state.faceDetector.status === 'loading') {
        setFaceStatusOverlay('slate', 'Loading face detector...');
      }
      updateCameraControlsState();

      await detectorPromise;
      if (state.camera.stream && state.activeTab === 'attendance' && getCameraEligibility().allowed) {
        if (state.faceDetector.status === 'ready') {
          startFaceDetectionLoop();
        }
        updateCameraControlsState();
      }
    } catch (err) {
      stopFaceDetectionLoop();
      let msg = 'Could not access camera.';
      if (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError') {
        msg = 'Camera permission denied. Please allow camera access in browser settings and tap Start Camera.';
      } else if (err.name === 'NotFoundError' || err.name === 'DevicesNotFoundError') {
        msg = 'No camera device found on this computer/phone.';
      } else if (err.message) {
        msg = 'Camera error: ' + err.message;
      }
      showCameraFallback(msg);
      updateCameraControlsState();
    }
  }

  function showCameraFallback(msg) {
    el.cameraFallbackBox.textContent = msg;
    el.cameraFallbackBox.classList.remove('hidden');
  }

  function captureSelfie() {
    const elig = getCameraEligibility();
    if (!elig.allowed) {
      showCameraFallback(elig.reason);
      clearCapturedSelfie();
      return;
    }

    if (!state.camera.stream || !el.selfieVideo.videoWidth) {
      showCameraFallback('Camera stream is not ready yet. Please wait a moment and try again.');
      return;
    }

    if (state.faceDetector.status === 'loading') {
      showCameraFallback('Face detector is still loading. Please wait a moment.');
      return;
    }

    if (state.faceDetector.status === 'ready' && !state.faceDetector.gate.canCapture) {
      showCameraFallback(state.faceDetector.gate.message || 'Center one clear face in the frame before capturing.');
      return;
    }

    const srcW = el.selfieVideo.videoWidth;
    const srcH = el.selfieVideo.videoHeight;
    const maxW = 480;
    const targetW = Math.min(maxW, srcW);
    const targetH = Math.round((srcH / srcW) * targetW);

    el.selfieCanvas.width = targetW;
    el.selfieCanvas.height = targetH;

    const ctx = el.selfieCanvas.getContext('2d');
    // Mirror horizontally to match preview
    ctx.save();
    ctx.translate(targetW, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(el.selfieVideo, 0, 0, targetW, targetH);
    ctx.restore();

    const dataUrl = el.selfieCanvas.toDataURL('image/jpeg', 0.6);
    const approxBytes = Math.round(((dataUrl.length - 'data:image/jpeg;base64,'.length) * 3) / 4);
    const sizeKb = Math.max(1, Math.round(approxBytes / 1024));

    state.camera.selfieBase64 = dataUrl;
    state.camera.sizeKb = sizeKb;

    // Stop camera stream right after capture to save battery
    stopCameraStream();

    el.selfieVideo.classList.add('hidden');
    el.cameraPlaceholder.classList.add('hidden');
    el.selfiePreviewImg.src = dataUrl;
    el.selfiePreviewImg.classList.remove('hidden');

    el.selfieStatusBadge.textContent = 'Captured (' + sizeKb + ' KB)';
    el.selfieStatusBadge.className = 'px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800';

    updateCameraControlsState();
    updatePunchButtonState();
  }

  function retakeSelfie() {
    if (!getCameraEligibility().allowed) {
      return;
    }
    clearCapturedSelfie();
    startCamera();
  }

  function clearCapturedSelfie() {
    stopCameraStream();
    state.camera.selfieBase64 = '';
    state.camera.sizeKb = 0;

    el.selfiePreviewImg.removeAttribute('src');
    el.selfiePreviewImg.classList.add('hidden');
    el.selfieVideo.classList.add('hidden');
    el.cameraPlaceholder.classList.remove('hidden');

    if (el.selfieCanvas) {
      const ctx = el.selfieCanvas.getContext('2d');
      if (ctx && el.selfieCanvas.width && el.selfieCanvas.height) {
        ctx.clearRect(0, 0, el.selfieCanvas.width, el.selfieCanvas.height);
      }
      el.selfieCanvas.width = 0;
      el.selfieCanvas.height = 0;
    }

    el.selfieStatusBadge.textContent = 'Not Captured';
    el.selfieStatusBadge.className = 'px-2.5 py-1 rounded-full text-xs font-bold bg-slate-100 text-slate-600';

    updateCameraControlsState();
    updatePunchButtonState();
  }

  function stopCameraStream() {
    stopFaceDetectionLoop();
    if (state.camera.stream) {
      state.camera.stream.getTracks().forEach(function (track) {
        track.stop();
      });
      state.camera.stream = null;
    }
    if (el.selfieVideo.srcObject) {
      el.selfieVideo.srcObject = null;
    }
    el.selfieVideo.classList.add('hidden');
    if (!state.camera.selfieBase64) {
      el.cameraPlaceholder.classList.remove('hidden');
    }
  }

  /* ==========================================================================
   * PUNCH IN / PUNCH OUT LOGIC
   * ========================================================================== */
  function updatePunchButtonState() {
    const staff = getSelectedPunchStaff();
    let label = 'Select Staff to Continue';
    let disabled = true;
    let reason = '';

    if (!staff) {
      label = 'Select Staff to Continue';
    } else {
      const st = state.todayStatus[staff.Staff_ID] || { status: 'not_in' };
      if (st.status === 'out') {
        label = 'Completed for Today';
        reason = 'Already punched in (' + st.in_time + ' IST) and punched out (' + st.out_time + ' IST) today.';
      } else {
        label = st.status === 'in' ? 'Punch Out' : 'Punch In';

        const isTestMode = String(state.config.GPS_Test_Mode || 'ON').toUpperCase() === 'ON';
        const allowed = Number(state.config.Allowed_Radius_Meters || 100);
        const selfieRequired = String(state.config.Selfie_Required || 'YES').toUpperCase() === 'YES';

        if (!state.isConfigured) {
          reason = 'Connect APPS_SCRIPT_URL in config.js to submit attendance.';
        } else if (state.gps.status !== 'ready') {
          reason = 'Waiting for valid GPS location before punching.';
        } else if (!isTestMode && state.gps.distanceMeters > allowed) {
          reason =
            'Outside allowed clinic radius (' +
            state.gps.distanceMeters +
            'm away; max ' +
            allowed +
            'm). Move closer and tap Refresh GPS.';
        } else if (selfieRequired && !state.camera.selfieBase64) {
          reason = 'Live selfie is required before submitting.';
        } else if (staff.Has_PIN && !el.staffPinInput.value.trim()) {
          reason = 'Enter your Staff PIN to unlock ' + label + '.';
        } else {
          disabled = false;
        }
      }
    }

    el.punchSubmitLabel.textContent = label;
    el.punchSubmitBtn.disabled = disabled;

    if (reason) {
      el.punchBlockReason.textContent = reason;
      el.punchBlockReason.classList.remove('hidden');
    } else {
      el.punchBlockReason.classList.add('hidden');
    }
  }

  async function handlePunchSubmit() {
    if (state.isSubmittingPunch) {
      return;
    }
    const staff = getSelectedPunchStaff();
    if (!staff) {
      return;
    }

    const st = state.todayStatus[staff.Staff_ID] || { status: 'not_in' };
    if (st.status === 'out') {
      updatePunchButtonState();
      return;
    }
    const action = st.status === 'in' ? 'punch_out' : 'punch_in';

    state.isSubmittingPunch = true;
    el.punchSubmitBtn.disabled = true;
    el.punchStaffSelect.disabled = true;
    el.staffSearchInput.disabled = true;
    updateCameraControlsState();
    el.punchSubmitSpinner.classList.remove('hidden');
    el.punchSubmitLabel.textContent = action === 'punch_in' ? 'Recording Punch In...' : 'Recording Punch Out...';
    el.punchConfirmationCard.classList.add('hidden');
    el.punchBlockReason.classList.add('hidden');

    try {
      const res = await apiPost({
        action: action,
        staff_id: staff.Staff_ID,
        pin: el.staffPinInput.value.trim(),
        lat: state.gps.lat,
        lng: state.gps.lng,
        selfie_base64: state.camera.selfieBase64
      });

      el.punchConfirmTitle.textContent =
        action === 'punch_in'
          ? 'Punch In Confirmed — ' + staff.Name
          : 'Punch Out Confirmed — ' + staff.Name;

      let detailsHtml = '';
      if (action === 'punch_in') {
        detailsHtml +=
          '<p><strong>Date:</strong> ' + escapeHtml(res.date_ist) + ' &bull; <strong>In Time:</strong> ' + escapeHtml(res.in_time_ist) + ' IST</p>' +
          '<p><strong>Punctuality:</strong> ' + escapeHtml(res.late_status) + (res.late_minutes > 0 ? ' (+' + res.late_minutes + ' min)' : '') + '</p>';
      } else {
        detailsHtml +=
          '<p><strong>Date:</strong> ' + escapeHtml(res.date_ist) + ' &bull; <strong>In:</strong> ' + escapeHtml(res.in_time_ist) + ' &bull; <strong>Out:</strong> ' + escapeHtml(res.out_time_ist) + ' IST</p>' +
          '<p><strong>Worked Hours:</strong> ' + escapeHtml(String(res.worked_hours)) + ' hrs &bull; <strong>Status:</strong> ' + escapeHtml(res.day_status) + '</p>';
      }
      detailsHtml += '<p><strong>GPS Distance:</strong> ' + escapeHtml(String(res.distance_m)) + 'm (' + escapeHtml(res.gps_mode_used) + ')</p>';
      if (res.selfie_url) {
        detailsHtml += '<p><a href="' + escapeHtml(res.selfie_url) + '" target="_blank" rel="noopener noreferrer" class="text-teal-800 underline font-semibold">View Saved Selfie</a></p>';
      }

      el.punchConfirmDetails.innerHTML = detailsHtml;
      el.punchConfirmationCard.classList.remove('hidden');

      clearCapturedSelfie();
      el.staffPinInput.value = '';
      await loadInitData();
    } catch (err) {
      el.punchBlockReason.textContent = err.message;
      el.punchBlockReason.classList.remove('hidden');
    } finally {
      state.isSubmittingPunch = false;
      el.punchStaffSelect.disabled = false;
      el.staffSearchInput.disabled = false;
      el.punchSubmitSpinner.classList.add('hidden');
      updateCameraControlsState();
      updatePunchButtonState();
    }
  }

  /* ==========================================================================
   * TAB 2: LEAVE REQUEST
   * ========================================================================== */
  async function loadStaffLeaves() {
    const staffId = el.leaveStaffSelect.value;
    if (!staffId) {
      el.staffLeavesList.innerHTML = '<p class="text-slate-500">Select your name above to view recent leave requests.</p>';
      return;
    }
    if (!state.isConfigured) {
      el.staffLeavesList.innerHTML = '<p class="text-amber-700">Connect backend in config.js to load leave history.</p>';
      return;
    }

    el.staffLeavesList.innerHTML = '<p class="text-slate-400">Loading leave requests...</p>';
    try {
      const data = await apiGet({ action: 'staff_leaves', staff_id: staffId });
      const leaves = data.leaves || [];
      if (leaves.length === 0) {
        el.staffLeavesList.innerHTML = '<p class="text-slate-500">No leave requests submitted yet.</p>';
        return;
      }

      el.staffLeavesList.innerHTML = leaves
        .map(function (l) {
          let pillClass = 'bg-amber-100 text-amber-800';
          if (l.Status === 'Approved') {
            pillClass = 'bg-emerald-100 text-emerald-800';
          } else if (l.Status === 'Rejected') {
            pillClass = 'bg-rose-100 text-rose-800';
          }
          return (
            '<div class="rounded-xl border border-slate-200 p-3 space-y-1">' +
            '<div class="flex items-center justify-between gap-2">' +
            '<span class="font-bold text-slate-900 text-xs sm:text-sm">' + escapeHtml(l.Leave_Type) + ' (' + escapeHtml(l.From_Date) + ' to ' + escapeHtml(l.To_Date) + ')</span>' +
            '<span class="px-2.5 py-0.5 rounded-full text-[11px] font-bold ' + pillClass + '">' + escapeHtml(l.Status) + '</span>' +
            '</div>' +
            '<p class="text-xs text-slate-600">' + escapeHtml(l.Reason) + '</p>' +
            (l.Admin_Remark ? '<p class="text-xs text-teal-800 font-medium">Admin remark: ' + escapeHtml(l.Admin_Remark) + '</p>' : '') +
            '<p class="text-[11px] text-slate-400">Submitted: ' + escapeHtml(l.Submitted_At_IST) + ' IST</p>' +
            '</div>'
          );
        })
        .join('');
    } catch (err) {
      el.staffLeavesList.innerHTML = '<p class="text-rose-600">' + escapeHtml(err.message) + '</p>';
    }
  }

  async function handleLeaveSubmit(e) {
    e.preventDefault();
    el.leaveFeedbackMsg.classList.add('hidden');

    if (!state.isConfigured) {
      showLeaveFeedback('Connect APPS_SCRIPT_URL in config.js first.', false);
      return;
    }

    const staffId = el.leaveStaffSelect.value;
    const fromDate = el.leaveFromDate.value;
    const toDate = el.leaveToDate.value;
    const reason = el.leaveReasonInput.value.trim();

    if (!staffId) {
      showLeaveFeedback('Please select your name first.', false);
      return;
    }
    if (!fromDate || !toDate) {
      showLeaveFeedback('Please select both From Date and To Date.', false);
      return;
    }
    if (toDate < fromDate) {
      showLeaveFeedback('To Date cannot be earlier than From Date.', false);
      return;
    }
    if (!reason) {
      showLeaveFeedback('Please enter a reason for the leave request.', false);
      return;
    }

    el.leaveSubmitBtn.disabled = true;
    el.leaveSubmitSpinner.classList.remove('hidden');

    try {
      const res = await apiPost({
        action: 'submit_leave',
        staff_id: staffId,
        leave_type: el.leaveTypeSelect.value,
        from_date: fromDate,
        to_date: toDate,
        reason: reason
      });

      showLeaveFeedback(res.message + ' (' + res.request_id + ')', true);
      el.leaveReasonInput.value = '';
      await loadStaffLeaves();
    } catch (err) {
      showLeaveFeedback(err.message, false);
    } finally {
      el.leaveSubmitBtn.disabled = false;
      el.leaveSubmitSpinner.classList.add('hidden');
    }
  }

  function showLeaveFeedback(msg, isSuccess) {
    el.leaveFeedbackMsg.textContent = msg;
    el.leaveFeedbackMsg.className =
      'rounded-xl p-3 text-sm font-medium ' +
      (isSuccess ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-rose-50 text-rose-800 border border-rose-200');
    el.leaveFeedbackMsg.classList.remove('hidden');
  }

  /* ==========================================================================
   * TAB 3: ADMIN PANEL (PASSCODE-LOCKED)
   * ========================================================================== */
  function syncAdminAuthUi() {
    const loggedIn = Boolean(state.adminPasscode);
    el.adminLoginCard.classList.toggle('hidden', loggedIn);
    el.adminDashboard.classList.toggle('hidden', !loggedIn);
  }

  async function handleAdminLogin(e) {
    e.preventDefault();
    el.adminLoginError.classList.add('hidden');
    const passcode = el.adminPasscodeInput.value.trim();

    if (!state.isConfigured) {
      el.adminLoginError.textContent = 'Backend URL is not configured in config.js yet.';
      el.adminLoginError.classList.remove('hidden');
      return;
    }

    el.adminLoginBtn.disabled = true;
    el.adminLoginSpinner.classList.remove('hidden');

    try {
      await apiPost({ action: 'admin_login', passcode: passcode });
      state.adminPasscode = passcode;
      sessionStorage.setItem(SESSION_PASSCODE_KEY, passcode);
      el.adminPasscodeInput.value = '';
      syncAdminAuthUi();
      await loadAdminDashboard();
    } catch (err) {
      el.adminLoginError.textContent = err.message;
      el.adminLoginError.classList.remove('hidden');
    } finally {
      el.adminLoginBtn.disabled = false;
      el.adminLoginSpinner.classList.add('hidden');
    }
  }

  function showAdminFeedback(msg, isSuccess) {
    if (!msg) {
      el.adminActionFeedback.classList.add('hidden');
      return;
    }
    el.adminActionFeedback.textContent = msg;
    el.adminActionFeedback.className =
      'rounded-xl p-3 text-xs sm:text-sm font-medium ' +
      (isSuccess ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-rose-50 text-rose-800 border border-rose-200');
    el.adminActionFeedback.classList.remove('hidden');
  }

  function handleAdminLogout() {
    state.adminPasscode = '';
    sessionStorage.removeItem(SESSION_PASSCODE_KEY);
    showAdminFeedback('', true);
    syncAdminAuthUi();
  }

  async function loadAdminDashboard() {
    if (!state.adminPasscode || !state.isConfigured) {
      return;
    }
    try {
      const data = await apiPost({
        action: 'admin_dashboard',
        passcode: state.adminPasscode
      });

      el.adminDashboardDate.textContent = 'Today (IST): ' + data.today_date_ist;
      el.kpiPresent.textContent = data.kpis.present;
      el.kpiLate.textContent = data.kpis.late;
      el.kpiNotIn.textContent = data.kpis.not_in;
      el.kpiMissedOut.textContent = data.kpis.missed_out;

      renderAdminTodayStaff(data.staff_rows || []);
      renderAdminPendingLeaves(data.pending_leaves || []);
      populateAdminSettingsForm(data.settings || {});
      setDefaultDatesFromIst(data.today_date_ist);

      await handleLoadPayroll();
    } catch (err) {
      if (err.message.toLowerCase().indexOf('passcode') !== -1) {
        handleAdminLogout();
        el.adminLoginError.textContent = err.message;
        el.adminLoginError.classList.remove('hidden');
      } else {
        showAdminFeedback('Admin dashboard error: ' + err.message, false);
      }
    }
  }

  function renderAdminTodayStaff(rows) {
    if (!rows.length) {
      el.adminTodayStaffContainer.innerHTML = '<p class="p-4 text-sm text-slate-500">No active staff configured.</p>';
      return;
    }

    el.adminTodayStaffContainer.innerHTML = rows
      .map(function (r) {
        let statusBadge = '<span class="px-2 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 text-slate-700">' + escapeHtml(r.Day_Status) + '</span>';
        if (r.Day_Status === 'Present') {
          statusBadge = '<span class="px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-800">Present</span>';
        } else if (r.Day_Status === 'Punched In') {
          statusBadge = '<span class="px-2 py-0.5 rounded-full text-[11px] font-bold bg-teal-100 text-teal-800">Punched In</span>';
        } else if (r.Day_Status === 'Half Day') {
          statusBadge = '<span class="px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-800">Half Day</span>';
        } else if (r.Day_Status === 'Missed Out' || r.Day_Status === 'Short') {
          statusBadge = '<span class="px-2 py-0.5 rounded-full text-[11px] font-bold bg-rose-100 text-rose-800">' + escapeHtml(r.Day_Status) + '</span>';
        }

        const lateHtml =
          r.Late_Status === 'Late'
            ? '<span class="text-xs font-bold text-amber-700">Late +' + r.Late_Minutes + 'm</span>'
            : r.Late_Status === 'On Time'
            ? '<span class="text-xs font-medium text-emerald-700">On Time</span>'
            : '';

        const selfieBtns = [];
        if (r.In_Selfie_URL) {
          selfieBtns.push('<a href="' + escapeHtml(r.In_Selfie_URL) + '" target="_blank" rel="noopener noreferrer" class="px-2 py-1 rounded-lg bg-teal-50 text-teal-800 hover:bg-teal-100 text-[11px] font-semibold">View IN Selfie</a>');
        }
        if (r.Out_Selfie_URL) {
          selfieBtns.push('<a href="' + escapeHtml(r.Out_Selfie_URL) + '" target="_blank" rel="noopener noreferrer" class="px-2 py-1 rounded-lg bg-slate-100 text-slate-800 hover:bg-slate-200 text-[11px] font-semibold">View OUT Selfie</a>');
        }

        const distParts = [];
        if (r.In_Distance_m !== '' && r.In_Distance_m !== null && r.In_Distance_m !== undefined) {
          distParts.push('In GPS: ' + r.In_Distance_m + 'm');
        }
        if (r.Out_Distance_m !== '' && r.Out_Distance_m !== null && r.Out_Distance_m !== undefined) {
          distParts.push('Out GPS: ' + r.Out_Distance_m + 'm');
        }

        return (
          '<div class="p-3.5 sm:px-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">' +
          '<div class="space-y-0.5">' +
          '<div class="flex flex-wrap items-center gap-2">' +
          '<span class="font-bold text-sm text-slate-900">' + escapeHtml(r.Name) + '</span>' +
          '<span class="text-xs text-slate-400">' + escapeHtml(r.Staff_ID) + (r.Role ? ' • ' + escapeHtml(r.Role) : '') + '</span>' +
          statusBadge +
          (r.Admin_Edited === 'YES' ? '<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-100 text-indigo-800">Admin Edited</span>' : '') +
          '</div>' +
          '<div class="flex flex-wrap items-center gap-3 text-xs text-slate-600">' +
          '<span>In: <strong>' + escapeHtml(r.In_Time_IST || '--') + '</strong></span>' +
          '<span>Out: <strong>' + escapeHtml(r.Out_Time_IST || '--') + '</strong></span>' +
          (r.Worked_Hours !== '' ? '<span>Hrs: <strong>' + escapeHtml(String(r.Worked_Hours)) + '</strong></span>' : '') +
          lateHtml +
          (distParts.length ? '<span class="text-slate-400">' + escapeHtml(distParts.join(' | ')) + '</span>' : '') +
          '</div>' +
          (r.Admin_Note ? '<p class="text-[11px] text-indigo-700">Note: ' + escapeHtml(r.Admin_Note) + '</p>' : '') +
          '</div>' +
          '<div class="flex items-center gap-1.5 shrink-0">' +
          (selfieBtns.length ? selfieBtns.join('') : '<span class="text-[11px] text-slate-400">No selfie</span>') +
          '</div>' +
          '</div>'
        );
      })
      .join('');
  }

  function renderAdminPendingLeaves(leaves) {
    el.pendingLeaveCountBadge.textContent = String(leaves.length);
    if (!leaves.length) {
      el.adminPendingLeavesContainer.innerHTML = '<p class="text-sm text-slate-500">No pending leave requests.</p>';
      return;
    }

    el.adminPendingLeavesContainer.innerHTML = leaves
      .map(function (l) {
        return (
          '<div class="rounded-xl border border-slate-200 p-3.5 space-y-2.5" data-leave-id="' + escapeHtml(l.Request_ID) + '">' +
          '<div class="flex flex-wrap items-center justify-between gap-2">' +
          '<div>' +
          '<p class="font-bold text-slate-900 text-sm">' + escapeHtml(l.Staff_Name) + ' <span class="text-xs font-normal text-slate-500">(' + escapeHtml(l.Staff_ID) + ')</span></p>' +
          '<p class="text-xs text-slate-600">' + escapeHtml(l.Leave_Type) + ' &bull; ' + escapeHtml(l.From_Date) + ' to ' + escapeHtml(l.To_Date) + '</p>' +
          '</div>' +
          '<span class="text-[11px] text-slate-400">' + escapeHtml(l.Submitted_At_IST) + '</span>' +
          '</div>' +
          '<p class="text-xs text-slate-700 bg-slate-50 rounded-lg p-2">' + escapeHtml(l.Reason) + '</p>' +
          '<div class="flex flex-col sm:flex-row gap-2">' +
          '<input type="text" placeholder="Optional admin remark..." class="leave-remark-input flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs" />' +
          '<div class="flex gap-2 shrink-0">' +
          '<button type="button" data-review-status="Approved" class="review-leave-btn px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold">Approve</button>' +
          '<button type="button" data-review-status="Rejected" class="review-leave-btn px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold">Reject</button>' +
          '</div>' +
          '</div>' +
          '</div>'
        );
      })
      .join('');
  }

  async function handleReviewLeaveClick(btn) {
    const card = btn.closest('[data-leave-id]');
    if (!card) {
      return;
    }
    const requestId = card.getAttribute('data-leave-id');
    const status = btn.getAttribute('data-review-status');
    const remark = card.querySelector('.leave-remark-input').value.trim();

    btn.disabled = true;
    try {
      const res = await apiPost({
        action: 'admin_review_leave',
        passcode: state.adminPasscode,
        request_id: requestId,
        status: status,
        admin_remark: remark
      });
      showAdminFeedback(res.message || ('Leave request ' + status.toLowerCase() + '.'), true);
      await loadAdminDashboard();
    } catch (err) {
      showAdminFeedback('Failed to update leave: ' + err.message, false);
      btn.disabled = false;
    }
  }

  async function handleOverrideSubmit(e) {
    e.preventDefault();
    const staffId = el.overrideStaffSelect.value;
    const dateVal = el.overrideDateInput.value;
    const inTime = el.overrideInTime.value;
    const outTime = el.overrideOutTime.value;
    const adminNote = el.overrideNoteInput.value.trim();

    if (!staffId || !dateVal || !inTime) {
      el.overrideFeedback.textContent = 'Staff, Date, and In Time are required.';
      el.overrideFeedback.className = 'ml-2 text-xs font-medium text-rose-600';
      return;
    }
    if (outTime && outTime <= inTime) {
      el.overrideFeedback.textContent = 'Out Time must be later than In Time.';
      el.overrideFeedback.className = 'ml-2 text-xs font-medium text-rose-600';
      return;
    }
    if (!adminNote) {
      el.overrideFeedback.textContent = 'Mandatory Admin Reason is required.';
      el.overrideFeedback.className = 'ml-2 text-xs font-medium text-rose-600';
      return;
    }

    el.overrideFeedback.textContent = 'Saving...';
    el.overrideFeedback.className = 'ml-2 text-xs font-medium text-slate-500';
    el.overrideSubmitBtn.disabled = true;

    try {
      const res = await apiPost({
        action: 'admin_override_log',
        passcode: state.adminPasscode,
        staff_id: staffId,
        date: dateVal,
        in_time: inTime,
        out_time: outTime,
        admin_note: adminNote
      });

      el.overrideFeedback.textContent = res.message;
      el.overrideFeedback.className = 'ml-2 text-xs font-medium text-emerald-700';
      el.overrideNoteInput.value = '';
      await Promise.all([loadAdminDashboard(), loadInitData()]);
    } catch (err) {
      el.overrideFeedback.textContent = err.message;
      el.overrideFeedback.className = 'ml-2 text-xs font-medium text-rose-600';
    } finally {
      el.overrideSubmitBtn.disabled = false;
    }
  }

  async function handleLoadPayroll() {
    const month = el.payrollMonthInput.value;
    if (!month) {
      return;
    }
    el.loadPayrollBtn.disabled = true;
    el.payrollTableBody.innerHTML = '<tr><td colspan="10" class="py-4 text-center text-slate-500">Calculating monthly summary...</td></tr>';

    try {
      const res = await apiPost({
        action: 'admin_monthly_summary',
        passcode: state.adminPasscode,
        month: month
      });

      state.payrollRows = res.summary || [];
      state.payrollMonth = res.month || month;
      el.downloadCsvBtn.disabled = state.payrollRows.length === 0;

      if (!state.payrollRows.length) {
        el.payrollTableBody.innerHTML = '<tr><td colspan="10" class="py-4 text-center text-slate-500">No active staff found.</td></tr>';
        return;
      }

      el.payrollTableBody.innerHTML = state.payrollRows
        .map(function (r) {
          return (
            '<tr class="hover:bg-slate-50">' +
            '<td class="py-2 px-2.5 font-semibold text-slate-900">' + escapeHtml(r.Staff_Name) + ' <span class="text-[10px] text-slate-400">(' + escapeHtml(r.Staff_ID) + ')</span></td>' +
            '<td class="py-2 px-2 text-center">' + r.Present_Full + '</td>' +
            '<td class="py-2 px-2 text-center">' + r.Half_Days + '</td>' +
            '<td class="py-2 px-2 text-center">' + r.Short_Days + '</td>' +
            '<td class="py-2 px-2 text-center text-rose-600 font-semibold">' + r.Missed_Out + '</td>' +
            '<td class="py-2 px-2 text-center text-amber-700">' + r.Late_Count + '</td>' +
            '<td class="py-2 px-2 text-center text-rose-700">' + r.Late_Penalty_Days + '</td>' +
            '<td class="py-2 px-2 text-center">' + r.Approved_Leaves + '</td>' +
            '<td class="py-2 px-2 text-center">' + r.Total_Worked_Hours + '</td>' +
            '<td class="py-2 px-2 text-right font-bold text-teal-700">' + r.Payable_Days + '</td>' +
            '</tr>'
          );
        })
        .join('');
    } catch (err) {
      el.payrollTableBody.innerHTML = '<tr><td colspan="10" class="py-4 text-center text-rose-600">' + escapeHtml(err.message) + '</td></tr>';
    } finally {
      el.loadPayrollBtn.disabled = false;
    }
  }

  function handleDownloadCsv() {
    if (!state.payrollRows.length) {
      return;
    }
    const headers = [
      'Month',
      'Staff_ID',
      'Staff_Name',
      'Present_Full',
      'Half_Days',
      'Short_Days',
      'Missed_Out',
      'Late_Count',
      'Late_Penalty_Days',
      'Approved_Leaves',
      'Total_Worked_Hours',
      'Payable_Days'
    ];
    const csvEscape = function (v) {
      const s = String(v === null || v === undefined ? '' : v);
      return '"' + s.replace(/"/g, '""') + '"';
    };

    const lines = [headers.join(',')];
    state.payrollRows.forEach(function (row) {
      lines.push(
        headers
          .map(function (h) {
            return csvEscape(row[h]);
          })
          .join(',')
      );
    });

    const blob = new Blob([lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'clinic_attendance_' + (state.payrollMonth || 'summary') + '.csv';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  function populateAdminSettingsForm(settings) {
    const isTestOn = String(settings.GPS_Test_Mode || 'ON').toUpperCase() === 'ON';
    el.settingGpsTestModeToggle.checked = isTestOn;
    el.setClinicTitle.value = settings.Clinic_Title || 'Clinic Staff Attendance';
    el.setAdminEmail.value = settings.Admin_Email || '';
    el.setAllowedRadius.value = settings.Allowed_Radius_Meters || '100';
    el.setGraceMinutes.value = settings.Grace_Minutes || '15';
    el.setShiftStart.value = settings.Shift_Start || '10:00';
    el.setShiftEnd.value = settings.Shift_End || '19:00';
    el.setClinicLat.value = settings.Clinic_Lat || '';
    el.setClinicLng.value = settings.Clinic_Lng || '';
    el.currentClinicCoordsDisplay.textContent =
      'Lat: ' + (settings.Clinic_Lat || '--') + ', Lng: ' + (settings.Clinic_Lng || '--');
  }

  async function handleGpsTestModeToggle() {
    const newVal = el.settingGpsTestModeToggle.checked ? 'ON' : 'OFF';
    el.settingsFeedback.textContent = 'Updating GPS Test Mode...';
    el.settingsFeedback.className = 'text-xs font-medium text-slate-500';
    try {
      await apiPost({
        action: 'admin_update_settings',
        passcode: state.adminPasscode,
        settings: { GPS_Test_Mode: newVal }
      });
      el.settingsFeedback.textContent = 'GPS Test Mode set to ' + newVal + '.';
      el.settingsFeedback.className = 'text-xs font-medium text-emerald-700';
      await loadInitData();
    } catch (err) {
      el.settingGpsTestModeToggle.checked = !el.settingGpsTestModeToggle.checked;
      el.settingsFeedback.textContent = err.message;
      el.settingsFeedback.className = 'text-xs font-medium text-rose-600';
    }
  }

  function handleSetClinicGpsHere() {
    if (!navigator.geolocation) {
      el.settingsFeedback.textContent = 'Geolocation is not supported in this browser.';
      el.settingsFeedback.className = 'text-xs font-medium text-rose-600';
      return;
    }
    el.setClinicGpsHereBtn.disabled = true;
    el.setClinicGpsHereBtn.textContent = 'Capturing GPS...';

    navigator.geolocation.getCurrentPosition(
      async function (pos) {
        const lat = pos.coords.latitude.toFixed(6);
        const lng = pos.coords.longitude.toFixed(6);
        el.setClinicLat.value = lat;
        el.setClinicLng.value = lng;
        el.currentClinicCoordsDisplay.textContent = 'Lat: ' + lat + ', Lng: ' + lng;

        try {
          await apiPost({
            action: 'admin_update_settings',
            passcode: state.adminPasscode,
            settings: { Clinic_Lat: lat, Clinic_Lng: lng }
          });
          el.settingsFeedback.textContent = 'Clinic GPS saved (' + lat + ', ' + lng + ').';
          el.settingsFeedback.className = 'text-xs font-medium text-emerald-700';
          await loadInitData();
        } catch (err) {
          el.settingsFeedback.textContent = err.message;
          el.settingsFeedback.className = 'text-xs font-medium text-rose-600';
        } finally {
          el.setClinicGpsHereBtn.disabled = false;
          el.setClinicGpsHereBtn.textContent = 'Set Current Location as Clinic GPS';
        }
      },
      function (err) {
        el.settingsFeedback.textContent = 'Could not fetch GPS: ' + err.message;
        el.settingsFeedback.className = 'text-xs font-medium text-rose-600';
        el.setClinicGpsHereBtn.disabled = false;
        el.setClinicGpsHereBtn.textContent = 'Set Current Location as Clinic GPS';
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
    );
  }

  async function handleSaveSettings(e) {
    e.preventDefault();
    el.saveSettingsBtn.disabled = true;
    el.settingsFeedback.textContent = 'Saving settings...';
    el.settingsFeedback.className = 'text-xs font-medium text-slate-500';

    try {
      await apiPost({
        action: 'admin_update_settings',
        passcode: state.adminPasscode,
        settings: {
          Clinic_Title: el.setClinicTitle.value.trim(),
          Admin_Email: el.setAdminEmail.value.trim(),
          GPS_Test_Mode: el.settingGpsTestModeToggle.checked ? 'ON' : 'OFF',
          Allowed_Radius_Meters: el.setAllowedRadius.value.trim(),
          Grace_Minutes: el.setGraceMinutes.value.trim(),
          Shift_Start: el.setShiftStart.value,
          Shift_End: el.setShiftEnd.value,
          Clinic_Lat: el.setClinicLat.value.trim(),
          Clinic_Lng: el.setClinicLng.value.trim()
        }
      });

      el.settingsFeedback.textContent = 'All clinic settings saved.';
      el.settingsFeedback.className = 'text-xs font-medium text-emerald-700';
      await Promise.all([loadInitData(), loadAdminDashboard()]);
    } catch (err) {
      el.settingsFeedback.textContent = err.message;
      el.settingsFeedback.className = 'text-xs font-medium text-rose-600';
    } finally {
      el.saveSettingsBtn.disabled = false;
    }
  }

  async function handleAddStaff(e) {
    e.preventDefault();
    const staffName = el.newStaffName.value.trim();
    if (!staffName) {
      el.addStaffFeedback.textContent = 'Staff Full Name is required.';
      el.addStaffFeedback.className = 'text-xs font-medium text-rose-600';
      return;
    }

    el.addStaffBtn.disabled = true;
    el.addStaffFeedback.textContent = 'Adding staff member...';
    el.addStaffFeedback.className = 'text-xs font-medium text-slate-500';

    try {
      const res = await apiPost({
        action: 'admin_add_staff',
        passcode: state.adminPasscode,
        name: staffName,
        role: el.newStaffRole.value.trim(),
        phone: el.newStaffPhone.value.trim(),
        custom_shift_start: el.newStaffShift.value,
        optional_pin: el.newStaffPin.value.trim()
      });

      el.addStaffFeedback.textContent = res.message;
      el.addStaffFeedback.className = 'text-xs font-medium text-emerald-700';
      el.addStaffForm.reset();
      await Promise.all([loadInitData(), loadAdminDashboard()]);
    } catch (err) {
      el.addStaffFeedback.textContent = err.message;
      el.addStaffFeedback.className = 'text-xs font-medium text-rose-600';
    } finally {
      el.addStaffBtn.disabled = false;
    }
  }

  /* ==========================================================================
   * NAVIGATION & EVENT BINDINGS
   * ========================================================================== */
  function switchTab(tabName) {
    state.activeTab = tabName;

    // Stop live camera tracks when leaving Attendance tab to save phone battery
    if (tabName !== 'attendance') {
      stopCameraStream();
    }
    updateCameraControlsState();

    el.navTabBtns.forEach(function (btn) {
      const isActive = btn.getAttribute('data-tab') === tabName;
      btn.className =
        'nav-tab-btn px-2 py-2 rounded-lg text-xs sm:text-sm font-semibold transition flex items-center justify-center gap-1.5 ' +
        (isActive ? 'bg-white text-teal-800 shadow-sm' : 'text-teal-100 hover:bg-teal-700/60');
    });

    el.tabPanels.forEach(function (panel) {
      panel.classList.toggle('hidden', panel.id !== 'tab-' + tabName);
    });

    if (tabName === 'admin') {
      syncAdminAuthUi();
      if (state.adminPasscode) {
        loadAdminDashboard();
      }
    }
  }

  function bindEvents() {
    el.navTabBtns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        switchTab(btn.getAttribute('data-tab'));
      });
    });

    el.refreshAppBtn.addEventListener('click', function () {
      if (state.isConfigured) {
        loadInitData();
      }
      requestGpsLocation();
    });
    el.retryInitBtn.addEventListener('click', loadInitData);

    // Tab 1 events
    el.staffSearchInput.addEventListener('input', function () {
      renderPunchStaffOptions(el.staffSearchInput.value);
      handlePunchStaffSelectionChange();
    });
    el.punchStaffSelect.addEventListener('change', function () {
      el.punchConfirmationCard.classList.add('hidden');
      handlePunchStaffSelectionChange();
    });
    el.staffPinInput.addEventListener('input', updatePunchButtonState);
    el.refreshGpsBtn.addEventListener('click', requestGpsLocation);

    el.startCameraBtn.addEventListener('click', startCamera);
    el.captureSelfieBtn.addEventListener('click', captureSelfie);
    el.retakeSelfieBtn.addEventListener('click', retakeSelfie);
    el.retryDetectorBtn.addEventListener('click', async function () {
      await initFaceDetector(true);
      if (state.camera.stream && state.activeTab === 'attendance' && state.faceDetector.status === 'ready') {
        startFaceDetectionLoop();
      }
      updateCameraControlsState();
    });
    el.punchSubmitBtn.addEventListener('click', handlePunchSubmit);

    // Stop camera stream if page is hidden/minimized
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) {
        stopCameraStream();
        updateCameraControlsState();
      }
    });

    // Tab 2 events
    el.leaveStaffSelect.addEventListener('change', loadStaffLeaves);
    el.leaveFromDate.addEventListener('change', function () {
      el.leaveToDate.min = el.leaveFromDate.value || '';
      if (el.leaveToDate.value && el.leaveFromDate.value && el.leaveToDate.value < el.leaveFromDate.value) {
        el.leaveToDate.value = el.leaveFromDate.value;
      }
    });
    el.refreshLeavesBtn.addEventListener('click', loadStaffLeaves);
    el.leaveForm.addEventListener('submit', handleLeaveSubmit);

    // Tab 3 events
    el.adminLoginForm.addEventListener('submit', handleAdminLogin);
    el.adminLogoutBtn.addEventListener('click', handleAdminLogout);
    el.adminRefreshBtn.addEventListener('click', loadAdminDashboard);

    el.adminPendingLeavesContainer.addEventListener('click', function (e) {
      const btn = e.target.closest('.review-leave-btn');
      if (btn) {
        handleReviewLeaveClick(btn);
      }
    });

    el.overrideForm.addEventListener('submit', handleOverrideSubmit);
    el.loadPayrollBtn.addEventListener('click', handleLoadPayroll);
    el.payrollMonthInput.addEventListener('change', handleLoadPayroll);
    el.downloadCsvBtn.addEventListener('click', handleDownloadCsv);

    el.settingGpsTestModeToggle.addEventListener('change', handleGpsTestModeToggle);
    el.setClinicGpsHereBtn.addEventListener('click', handleSetClinicGpsHere);
    el.settingsForm.addEventListener('submit', handleSaveSettings);
    el.addStaffForm.addEventListener('submit', handleAddStaff);
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  window.ClinicFaceUtils = Object.freeze({
    evaluateFaceDetections: evaluateFaceDetections,
    MEDIAPIPE_VISION_BUNDLE_URL: MEDIAPIPE_VISION_BUNDLE_URL,
    MEDIAPIPE_WASM_DIR: MEDIAPIPE_WASM_DIR,
    MEDIAPIPE_FACE_MODEL_URL: MEDIAPIPE_FACE_MODEL_URL,
    FACE_MIN_CONFIDENCE: FACE_MIN_CONFIDENCE,
    FACE_MIN_SIZE_RATIO: FACE_MIN_SIZE_RATIO
  });

  document.addEventListener('DOMContentLoaded', bootstrap);
})();
