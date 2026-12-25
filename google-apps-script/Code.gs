/**
 * Clinic Staff Attendance System — Google Apps Script Backend
 *
 * Deployment:
 *   1. Open Google Sheet -> Extensions -> Apps Script -> paste this file as Code.gs.
 *   2. Run `setupClinicAttendance()` once to create the 5 sheets, Drive selfie folder,
 *      default settings, sample staff, and automated triggers.
 *   3. Deploy -> New deployment -> Web app (Execute as: Me, Who has access: Anyone).
 *   4. Paste the Web App URL into `config.js` on the frontend.
 */

const IST_TIMEZONE = 'Asia/Kolkata';
const SELFIE_FOLDER_NAME = 'Clinic_Attendance_Selfies';

const SHEET_NAMES = {
  SETTINGS: 'Settings',
  STAFF: 'Staff',
  DAILY_LOGS: 'Daily_Logs',
  LEAVE_REQUESTS: 'Leave_Requests',
  MONTHLY_SUMMARY: 'Monthly_Summary'
};

const SHEET_HEADERS = {
  Settings: ['Key', 'Value', 'Description'],
  Staff: [
    'Staff_ID',
    'Name',
    'Role',
    'Phone',
    'Active',
    'Custom_Shift_Start',
    'Custom_Week_Off',
    'Optional_PIN'
  ],
  Daily_Logs: [
    'Log_ID',
    'Date',
    'Staff_ID',
    'Staff_Name',
    'In_Time_IST',
    'Out_Time_IST',
    'Worked_Hours',
    'Late_Status',
    'Late_Minutes',
    'Day_Status',
    'In_Distance_m',
    'Out_Distance_m',
    'In_Coords',
    'Out_Coords',
    'GPS_Mode_Used',
    'In_Selfie_URL',
    'Out_Selfie_URL',
    'Admin_Edited',
    'Admin_Note'
  ],
  Leave_Requests: [
    'Request_ID',
    'Submitted_At_IST',
    'Staff_ID',
    'Staff_Name',
    'Leave_Type',
    'From_Date',
    'To_Date',
    'Reason',
    'Status',
    'Reviewed_At_IST',
    'Admin_Remark'
  ],
  Monthly_Summary: [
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
  ]
};

const DEFAULT_SETTINGS = [
  ['Clinic_Title', 'Clinic Staff Attendance', 'White-label title shown in the app header and emails'],
  ['Admin_Email', 'replace-with-admin@gmail.com', 'Email address for daily summaries, missed punch alerts, and leave notices'],
  ['Admin_Passcode', '123456', 'Passcode required to unlock the Admin Panel (change immediately)'],
  ['GPS_Test_Mode', 'ON', 'ON = allows punch from anywhere while logging distance; OFF = strict radius check'],
  ['Clinic_Lat', '23.0225', 'Clinic latitude (use Admin Panel button to auto-set from phone)'],
  ['Clinic_Lng', '72.5714', 'Clinic longitude (use Admin Panel button to auto-set from phone)'],
  ['Allowed_Radius_Meters', '100', 'Maximum allowed GPS distance in meters when GPS_Test_Mode is OFF'],
  ['Shift_Start', '10:00', 'Default shift start time in 24-hour IST (HH:MM)'],
  ['Shift_End', '19:00', 'Default shift end time in 24-hour IST (HH:MM)'],
  ['Grace_Minutes', '15', 'Minutes after Shift_Start before a punch-in is marked Late'],
  ['Full_Day_Min_Hours', '7.5', 'Minimum worked hours for Present (Full Day) status'],
  ['Half_Day_Min_Hours', '4.0', 'Minimum worked hours for Half Day status (below this = Short)'],
  ['Lates_Per_Half_Day', '3', 'Number of late arrivals that trigger a 0.5 day penalty'],
  ['Default_Week_Off', 'Sunday', 'Clinic weekly off day (skips morning summary email)'],
  ['Selfie_Required', 'YES', 'YES = live selfie mandatory for Punch In/Out; NO = optional'],
  ['Selfie_Retention_Days', '90', 'Days before old selfies are automatically moved to Drive trash'],
  ['Selfie_Folder_ID', '', 'Auto-filled Google Drive folder ID for staff selfies']
];

const SAMPLE_STAFF = [
  ['STF001', 'Aarav Patel', 'Receptionist', '9800000001', 'YES', '', 'Sunday', ''],
  ['STF002', 'Priya Sharma', 'Staff Nurse', '9800000002', 'YES', '', 'Sunday', ''],
  ['STF003', 'Rohan Verma', 'Lab Technician', '9800000003', 'YES', '', 'Sunday', '']
];

const EDITABLE_SETTINGS_KEYS = [
  'Clinic_Title',
  'Admin_Email',
  'GPS_Test_Mode',
  'Clinic_Lat',
  'Clinic_Lng',
  'Allowed_Radius_Meters',
  'Shift_Start',
  'Shift_End',
  'Grace_Minutes',
  'Full_Day_Min_Hours',
  'Half_Day_Min_Hours',
  'Lates_Per_Half_Day',
  'Default_Week_Off',
  'Selfie_Required',
  'Selfie_Retention_Days'
];

/* ============================================================================
 * 1. ONE-CLICK INITIALIZER & TRIGGERS
 * ============================================================================ */

/**
 * Run this function once from the Apps Script editor to initialize
 * the spreadsheet tabs, Drive selfie folder, default settings, sample staff,
 * and automated time-driven triggers.
 */
function setupClinicAttendance() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  ss.setSpreadsheetTimeZone(IST_TIMEZONE);

  // 1. Ensure all 5 sheets exist with formatted frozen headers
  Object.keys(SHEET_HEADERS).forEach(function (sheetName) {
    ensureSheetWithHeaders_(ss, sheetName, SHEET_HEADERS[sheetName]);
  });

  // 2. Ensure plain-text formatting on date/time/ID columns to prevent Sheets auto-casting
  applyTextColumnFormats_(ss);

  // 3. Populate missing default Settings keys without overwriting existing values
  const settingsSheet = ss.getSheetByName(SHEET_NAMES.SETTINGS);
  const existingSettings = getSettingsMap_(ss);
  const rowsToAdd = [];
  DEFAULT_SETTINGS.forEach(function (entry) {
    if (!Object.prototype.hasOwnProperty.call(existingSettings, entry[0])) {
      rowsToAdd.push(entry);
    }
  });
  if (rowsToAdd.length > 0) {
    const startRow = settingsSheet.getLastRow() + 1;
    settingsSheet.getRange(startRow, 1, rowsToAdd.length, 3).setNumberFormat('@').setValues(rowsToAdd);
  }

  // 4. Create or reuse Google Drive selfie folder and store its ID in Settings
  const folderId = ensureSelfieFolder_(ss);
  setSettingValue_(ss, 'Selfie_Folder_ID', folderId);

  // 5. Seed sample staff only if Staff tab has no data rows yet
  const staffSheet = ss.getSheetByName(SHEET_NAMES.STAFF);
  if (staffSheet.getLastRow() <= 1) {
    staffSheet
      .getRange(2, 1, SAMPLE_STAFF.length, SHEET_HEADERS.Staff.length)
      .setNumberFormat('@')
      .setValues(SAMPLE_STAFF);
  }

  // 6. Seed current IST month rows immediately in Monthly_Summary
  syncMonthlySummary(ss, formatIstMonth_(new Date()), getSettingsMap_(ss));

  // 7. Install time-driven triggers cleanly (removing duplicates first)
  installTriggers_();

  Logger.log('Setup complete. Selfie Folder ID: ' + folderId);
  return {
    ok: true,
    message: 'Clinic Staff Attendance setup completed.',
    selfie_folder_id: folderId
  };
}

function ensureSheetWithHeaders_(ss, sheetName, headers) {
  let sheet = ss.getSheetByName(sheetName);
  if (!sheet) {
    sheet = ss.insertSheet(sheetName);
  }

  const lastRow = sheet.getLastRow();
  if (lastRow === 0) {
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
  } else {
    const currentHeaders = sheet.getRange(1, 1, 1, headers.length).getValues()[0];
    const isEmpty = currentHeaders.every(function (v) {
      return String(v).trim() === '';
    });
    if (isEmpty) {
      sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    }
  }

  const headerRange = sheet.getRange(1, 1, 1, headers.length);
  headerRange
    .setBackground('#0f766e')
    .setFontColor('#ffffff')
    .setFontWeight('bold')
    .setVerticalAlignment('middle');
  sheet.setFrozenRows(1);
  sheet.setRowHeight(1, 30);

  for (let col = 1; col <= headers.length; col++) {
    const width = Math.max(120, String(headers[col - 1]).length * 10 + 24);
    sheet.setColumnWidth(col, Math.min(width, 260));
  }

  return sheet;
}

function applyTextColumnFormats_(ss) {
  const settingsSheet = ss.getSheetByName(SHEET_NAMES.SETTINGS);
  settingsSheet.getRange('A2:B100').setNumberFormat('@');

  const staffSheet = ss.getSheetByName(SHEET_NAMES.STAFF);
  staffSheet.getRange('A2:A200').setNumberFormat('@');
  staffSheet.getRange('D2:D200').setNumberFormat('@');
  staffSheet.getRange('F2:F200').setNumberFormat('@');
  staffSheet.getRange('H2:H200').setNumberFormat('@');

  const logsSheet = ss.getSheetByName(SHEET_NAMES.DAILY_LOGS);
  logsSheet.getRange('B2:B2000').setNumberFormat('@');
  logsSheet.getRange('E2:F2000').setNumberFormat('@');

  const leaveSheet = ss.getSheetByName(SHEET_NAMES.LEAVE_REQUESTS);
  leaveSheet.getRange('F2:G1000').setNumberFormat('@');

  const summarySheet = ss.getSheetByName(SHEET_NAMES.MONTHLY_SUMMARY);
  summarySheet.getRange('A2:B1000').setNumberFormat('@');
}

function ensureSelfieFolder_(ss) {
  const settings = getSettingsMap_(ss);
  const existingId = String(settings.Selfie_Folder_ID || '').trim();
  if (existingId) {
    try {
      const folder = DriveApp.getFolderById(existingId);
      if (folder && !folder.isTrashed()) {
        return folder.getId();
      }
    } catch (err) {
      // Folder missing or inaccessible; fall through to search/create
    }
  }

  const matches = DriveApp.getFoldersByName(SELFIE_FOLDER_NAME);
  while (matches.hasNext()) {
    const candidate = matches.next();
    if (!candidate.isTrashed()) {
      return candidate.getId();
    }
  }

  const created = DriveApp.createFolder(SELFIE_FOLDER_NAME);
  return created.getId();
}

function installTriggers_() {
  const handlerNames = [
    'sendDailyMorningSummary',
    'flagMissedPunchOuts',
    'cleanupOldSelfies'
  ];

  ScriptApp.getProjectTriggers().forEach(function (trigger) {
    if (handlerNames.indexOf(trigger.getHandlerFunction()) !== -1) {
      ScriptApp.deleteTrigger(trigger);
    }
  });

  // Daily morning summary around 10:45 AM IST
  ScriptApp.newTrigger('sendDailyMorningSummary')
    .timeBased()
    .everyDays(1)
    .atHour(10)
    .nearMinute(45)
    .inTimezone(IST_TIMEZONE)
    .create();

  // Nightly missed punch-out check around 9:30 PM IST
  ScriptApp.newTrigger('flagMissedPunchOuts')
    .timeBased()
    .everyDays(1)
    .atHour(21)
    .nearMinute(30)
    .inTimezone(IST_TIMEZONE)
    .create();

  // Weekly selfie retention cleanup on Sunday around 2:15 AM IST
  ScriptApp.newTrigger('cleanupOldSelfies')
    .timeBased()
    .onWeekDay(ScriptApp.WeekDay.SUNDAY)
    .atHour(2)
    .nearMinute(15)
    .inTimezone(IST_TIMEZONE)
    .create();
}

/* ============================================================================
 * 2. WEB APP ENTRYPOINTS (CORS-SAFE JSON)
 * ============================================================================ */

function doGet(e) {
  try {
    const params = (e && e.parameter) ? e.parameter : {};
    const action = String(params.action || 'init').trim();
    const ss = SpreadsheetApp.getActiveSpreadsheet();

    if (action === 'init') {
      return jsonResponse_(handleInit_(ss));
    }
    if (action === 'staff_leaves') {
      const staffId = String(params.staff_id || '').trim();
      return jsonResponse_(handleStaffLeaves_(ss, staffId));
    }

    return jsonResponse_({ ok: false, error: 'Unknown GET action: ' + action });
  } catch (err) {
    return jsonResponse_({ ok: false, error: err && err.message ? err.message : String(err) });
  }
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  let lockAcquired = false;

  try {
    lock.waitLock(15000);
    lockAcquired = true;

    if (!e || !e.postData || !e.postData.contents) {
      return jsonResponse_({ ok: false, error: 'Empty request body.' });
    }

    let payload;
    try {
      payload = JSON.parse(e.postData.contents);
    } catch (parseErr) {
      return jsonResponse_({ ok: false, error: 'Invalid JSON payload.' });
    }

    const action = String(payload.action || '').trim();
    const ss = SpreadsheetApp.getActiveSpreadsheet();

    // Public staff actions
    if (action === 'punch_in') {
      return jsonResponse_(handlePunchIn_(ss, payload));
    }
    if (action === 'punch_out') {
      return jsonResponse_(handlePunchOut_(ss, payload));
    }
    if (action === 'submit_leave') {
      return jsonResponse_(handleSubmitLeave_(ss, payload));
    }

    // Admin actions (require server-side passcode verification)
    if (action.indexOf('admin_') === 0) {
      const settings = getSettingsMap_(ss);
      const expectedPasscode = String(settings.Admin_Passcode || '').trim();
      const providedPasscode = String(payload.passcode || '').trim();

      if (!expectedPasscode || providedPasscode !== expectedPasscode) {
        return jsonResponse_({ ok: false, error: 'Invalid admin passcode.' });
      }

      if (action === 'admin_login') {
        return jsonResponse_({
          ok: true,
          clinic_title: getClinicTitle_(settings),
          message: 'Admin authenticated.'
        });
      }
      if (action === 'admin_dashboard') {
        return jsonResponse_(handleAdminDashboard_(ss, settings));
      }
      if (action === 'admin_review_leave') {
        return jsonResponse_(handleAdminReviewLeave_(ss, settings, payload));
      }
      if (action === 'admin_override_log') {
        return jsonResponse_(handleAdminOverrideLog_(ss, settings, payload));
      }
      if (action === 'admin_update_settings') {
        return jsonResponse_(handleAdminUpdateSettings_(ss, payload));
      }
      if (action === 'admin_monthly_summary') {
        return jsonResponse_(handleAdminMonthlySummary_(ss, settings, payload));
      }
      if (action === 'admin_add_staff') {
        return jsonResponse_(handleAdminAddStaff_(ss, payload));
      }

      return jsonResponse_({ ok: false, error: 'Unknown admin action: ' + action });
    }

    return jsonResponse_({ ok: false, error: 'Unknown POST action: ' + action });
  } catch (err) {
    return jsonResponse_({ ok: false, error: err && err.message ? err.message : String(err) });
  } finally {
    if (lockAcquired) {
      lock.releaseLock();
    }
  }
}

function jsonResponse_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

/* ============================================================================
 * 3. PUBLIC ENDPOINT HANDLERS
 * ============================================================================ */

function handleInit_(ss) {
  const settings = getSettingsMap_(ss);
  const now = new Date();
  const todayIst = formatIstDate_(now);
  const timeIst = formatIstTimeSeconds_(now);

  const staffRows = getStaffList_(ss).filter(function (s) {
    return isYes_(s.Active);
  });

  const todayLogs = getLogsForDateMap_(ss, todayIst);
  const todayStatus = {};

  staffRows.forEach(function (s) {
    const log = todayLogs[s.Staff_ID];
    if (!log) {
      todayStatus[s.Staff_ID] = {
        status: 'not_in',
        in_time: '',
        out_time: '',
        day_status: '',
        late_status: '',
        late_minutes: 0
      };
    } else if (log.In_Time_IST && !log.Out_Time_IST) {
      todayStatus[s.Staff_ID] = {
        status: 'in',
        in_time: log.In_Time_IST,
        out_time: '',
        day_status: log.Day_Status,
        late_status: log.Late_Status,
        late_minutes: Number(log.Late_Minutes || 0)
      };
    } else {
      todayStatus[s.Staff_ID] = {
        status: 'out',
        in_time: log.In_Time_IST,
        out_time: log.Out_Time_IST,
        day_status: log.Day_Status,
        late_status: log.Late_Status,
        late_minutes: Number(log.Late_Minutes || 0)
      };
    }
  });

  const publicStaff = staffRows.map(function (s) {
    return {
      Staff_ID: s.Staff_ID,
      Name: s.Name,
      Role: s.Role,
      Has_PIN: String(s.Optional_PIN || '').trim().length > 0,
      Custom_Shift_Start: s.Custom_Shift_Start
    };
  });

  return {
    ok: true,
    config: {
      Clinic_Title: getClinicTitle_(settings),
      GPS_Test_Mode: String(settings.GPS_Test_Mode || 'ON').toUpperCase(),
      Clinic_Lat: numSetting_(settings.Clinic_Lat, 0),
      Clinic_Lng: numSetting_(settings.Clinic_Lng, 0),
      Allowed_Radius_Meters: numSetting_(settings.Allowed_Radius_Meters, 100),
      Selfie_Required: String(settings.Selfie_Required || 'YES').toUpperCase(),
      Shift_Start: String(settings.Shift_Start || '10:00'),
      Shift_End: String(settings.Shift_End || '19:00'),
      Grace_Minutes: numSetting_(settings.Grace_Minutes, 15),
      Server_Date_IST: todayIst,
      Server_Time_IST: timeIst
    },
    staff: publicStaff,
    today_status: todayStatus
  };
}

function handleStaffLeaves_(ss, staffId) {
  if (!staffId) {
    return { ok: false, error: 'staff_id is required.' };
  }
  const sheet = ss.getSheetByName(SHEET_NAMES.LEAVE_REQUESTS);
  const rows = readSheetObjects_(sheet, SHEET_HEADERS.Leave_Requests);
  const filtered = rows
    .filter(function (r) {
      return String(r.Staff_ID).trim() === staffId;
    })
    .reverse()
    .slice(0, 20)
    .map(function (r) {
      return {
        Request_ID: r.Request_ID,
        Submitted_At_IST: r.Submitted_At_IST,
        Staff_ID: r.Staff_ID,
        Staff_Name: r.Staff_Name,
        Leave_Type: r.Leave_Type,
        From_Date: normalizeDateStr_(r.From_Date),
        To_Date: normalizeDateStr_(r.To_Date),
        Reason: r.Reason,
        Status: r.Status,
        Reviewed_At_IST: r.Reviewed_At_IST,
        Admin_Remark: r.Admin_Remark
      };
    });

  return { ok: true, leaves: filtered };
}

function handlePunchIn_(ss, payload) {
  const settings = getSettingsMap_(ss);
  const staffId = String(payload.staff_id || '').trim();
  const pin = String(payload.pin || '').trim();
  const staff = findActiveStaff_(ss, staffId);

  if (!staff) {
    return { ok: false, error: 'Selected staff member is not active or does not exist.' };
  }

  const expectedPin = String(staff.Optional_PIN || '').trim();
  if (expectedPin && pin !== expectedPin) {
    return { ok: false, error: 'Invalid Staff PIN. Please try again.' };
  }

  const now = new Date();
  const todayIst = formatIstDate_(now);
  const timeIst = formatIstTime_(now);

  // Prevent duplicate Punch In
  const logsSheet = ss.getSheetByName(SHEET_NAMES.DAILY_LOGS);
  const existing = findLogRowForStaffDate_(logsSheet, todayIst, staffId);
  if (existing) {
    return {
      ok: false,
      error: 'Already punched in today at ' + existing.data.In_Time_IST + ' IST.'
    };
  }

  // GPS validation
  const gpsCheck = validateGps_(settings, payload.lat, payload.lng);
  if (!gpsCheck.ok) {
    return { ok: false, error: gpsCheck.error };
  }

  // Live Selfie requirement
  const selfieRequired = isYes_(settings.Selfie_Required || 'YES');
  const selfieBase64 = String(payload.selfie_base64 || '').trim();
  if (selfieRequired && !isValidSelfieBase64_(selfieBase64)) {
    return { ok: false, error: 'Valid live selfie image is required to Punch In.' };
  }
  if (selfieBase64 && !isValidSelfieBase64_(selfieBase64)) {
    return { ok: false, error: 'Invalid selfie image format.' };
  }

  let selfieUrl = '';
  if (selfieBase64) {
    const fileName = todayIst + '_' + staffId + '_IN.jpg';
    selfieUrl = saveSelfieToDrive_(ss, settings, selfieBase64, fileName);
  }

  // Late calculation against Custom_Shift_Start || Shift_Start + Grace_Minutes
  const effectiveShiftStart = normalizeTimeStr_(staff.Custom_Shift_Start) || normalizeTimeStr_(settings.Shift_Start) || '10:00';
  const graceMinutes = numSetting_(settings.Grace_Minutes, 15);
  const lateCalc = calculateLate_(timeIst, effectiveShiftStart, graceMinutes);

  const logId = 'LOG-' + Utilities.formatDate(now, IST_TIMEZONE, 'yyyyMMdd-HHmmss') + '-' + staffId;
  const newRow = [
    logId,
    todayIst,
    staffId,
    staff.Name,
    timeIst,
    '',
    '',
    lateCalc.lateStatus,
    lateCalc.lateMinutes,
    'Punched In',
    gpsCheck.distanceMeters,
    '',
    gpsCheck.coordsStr,
    '',
    gpsCheck.gpsMode,
    selfieUrl,
    '',
    'NO',
    ''
  ];

  const nextRow = logsSheet.getLastRow() + 1;
  logsSheet.getRange(nextRow, 2).setNumberFormat('@');
  logsSheet.getRange(nextRow, 5, 1, 2).setNumberFormat('@');
  logsSheet.getRange(nextRow, 1, 1, SHEET_HEADERS.Daily_Logs.length).setValues([newRow]);

  syncMonthlySummary(ss, todayIst.slice(0, 7), settings);

  return {
    ok: true,
    message: 'Punch In recorded successfully.',
    log_id: logId,
    date_ist: todayIst,
    in_time_ist: timeIst,
    late_status: lateCalc.lateStatus,
    late_minutes: lateCalc.lateMinutes,
    distance_m: gpsCheck.distanceMeters,
    gps_mode_used: gpsCheck.gpsMode,
    selfie_url: selfieUrl
  };
}

function handlePunchOut_(ss, payload) {
  const settings = getSettingsMap_(ss);
  const staffId = String(payload.staff_id || '').trim();
  const pin = String(payload.pin || '').trim();
  const staff = findActiveStaff_(ss, staffId);

  if (!staff) {
    return { ok: false, error: 'Selected staff member is not active or does not exist.' };
  }

  const expectedPin = String(staff.Optional_PIN || '').trim();
  if (expectedPin && pin !== expectedPin) {
    return { ok: false, error: 'Invalid Staff PIN. Please try again.' };
  }

  const now = new Date();
  const todayIst = formatIstDate_(now);
  const timeIst = formatIstTime_(now);

  const logsSheet = ss.getSheetByName(SHEET_NAMES.DAILY_LOGS);
  const existing = findLogRowForStaffDate_(logsSheet, todayIst, staffId);
  if (!existing || !existing.data.In_Time_IST) {
    return { ok: false, error: 'No Punch In found for today. Please Punch In first.' };
  }
  if (existing.data.Out_Time_IST) {
    return {
      ok: false,
      error: 'Already punched out today at ' + existing.data.Out_Time_IST + ' IST.'
    };
  }

  // GPS validation
  const gpsCheck = validateGps_(settings, payload.lat, payload.lng);
  if (!gpsCheck.ok) {
    return { ok: false, error: gpsCheck.error };
  }

  // Live Selfie requirement
  const selfieRequired = isYes_(settings.Selfie_Required || 'YES');
  const selfieBase64 = String(payload.selfie_base64 || '').trim();
  if (selfieRequired && !isValidSelfieBase64_(selfieBase64)) {
    return { ok: false, error: 'Valid live selfie image is required to Punch Out.' };
  }
  if (selfieBase64 && !isValidSelfieBase64_(selfieBase64)) {
    return { ok: false, error: 'Invalid selfie image format.' };
  }

  let selfieUrl = '';
  if (selfieBase64) {
    const fileName = todayIst + '_' + staffId + '_OUT.jpg';
    selfieUrl = saveSelfieToDrive_(ss, settings, selfieBase64, fileName);
  }

  const inTimeStr = normalizeTimeStr_(existing.data.In_Time_IST);
  const workedHours = calculateWorkedHours_(inTimeStr, timeIst);
  const dayStatus = deriveDayStatus_(workedHours, settings);

  const rowNum = existing.rowIndex;
  logsSheet.getRange(rowNum, 6).setNumberFormat('@').setValue(timeIst);          // Out_Time_IST
  logsSheet.getRange(rowNum, 7).setValue(workedHours);                           // Worked_Hours
  logsSheet.getRange(rowNum, 10).setValue(dayStatus);                            // Day_Status
  logsSheet.getRange(rowNum, 12).setValue(gpsCheck.distanceMeters);              // Out_Distance_m
  logsSheet.getRange(rowNum, 14).setValue(gpsCheck.coordsStr);                   // Out_Coords
  logsSheet.getRange(rowNum, 15).setValue(gpsCheck.gpsMode);                     // GPS_Mode_Used
  logsSheet.getRange(rowNum, 17).setValue(selfieUrl);                            // Out_Selfie_URL

  syncMonthlySummary(ss, todayIst.slice(0, 7), settings);

  return {
    ok: true,
    message: 'Punch Out recorded successfully.',
    date_ist: todayIst,
    in_time_ist: inTimeStr,
    out_time_ist: timeIst,
    worked_hours: workedHours,
    day_status: dayStatus,
    distance_m: gpsCheck.distanceMeters,
    gps_mode_used: gpsCheck.gpsMode,
    selfie_url: selfieUrl
  };
}

function handleSubmitLeave_(ss, payload) {
  const settings = getSettingsMap_(ss);
  const staffId = String(payload.staff_id || '').trim();
  const leaveType = String(payload.leave_type || '').trim();
  const fromDate = normalizeDateStr_(payload.from_date);
  const toDate = normalizeDateStr_(payload.to_date);
  const reason = String(payload.reason || '').trim();

  const staff = findActiveStaff_(ss, staffId);
  if (!staff) {
    return { ok: false, error: 'Selected staff member is not active or does not exist.' };
  }
  if (leaveType !== 'Full Day' && leaveType !== 'Half Day') {
    return { ok: false, error: 'Leave type must be Full Day or Half Day.' };
  }
  if (!isValidDateStr_(fromDate) || !isValidDateStr_(toDate)) {
    return { ok: false, error: 'Valid From Date and To Date (YYYY-MM-DD) are required.' };
  }
  if (toDate < fromDate) {
    return { ok: false, error: 'To Date cannot be earlier than From Date.' };
  }
  if (!reason) {
    return { ok: false, error: 'Please enter a reason for the leave request.' };
  }

  const now = new Date();
  const submittedAtIst = formatIstTimestamp_(now);
  const requestId = 'LR-' + Utilities.formatDate(now, IST_TIMEZONE, 'yyyyMMdd-HHmmss') + '-' + staffId;

  const leaveSheet = ss.getSheetByName(SHEET_NAMES.LEAVE_REQUESTS);
  const newRow = [
    requestId,
    submittedAtIst,
    staffId,
    staff.Name,
    leaveType,
    fromDate,
    toDate,
    reason,
    'Pending',
    '',
    ''
  ];

  const nextRow = leaveSheet.getLastRow() + 1;
  leaveSheet.getRange(nextRow, 6, 1, 2).setNumberFormat('@');
  leaveSheet.getRange(nextRow, 1, 1, SHEET_HEADERS.Leave_Requests.length).setValues([newRow]);

  // Notify admin immediately by email
  const adminEmail = getValidAdminEmail_(settings);
  if (adminEmail) {
    const clinicTitle = getClinicTitle_(settings);
    const subject = '[' + clinicTitle + '] New Leave Request: ' + staff.Name + ' (' + leaveType + ')';
    const htmlBody =
      '<div style="font-family:Arial,sans-serif;color:#1e293b;max-width:560px;">' +
      '<h2 style="color:#0f766e;margin-bottom:8px;">' + escapeHtml_(clinicTitle) + ' — New Leave Request</h2>' +
      '<p>A staff member has submitted a leave request for review:</p>' +
      '<table style="border-collapse:collapse;width:100%;margin-top:8px;">' +
      '<tr><td style="padding:6px 10px;border:1px solid #cbd5e1;font-weight:bold;">Staff</td><td style="padding:6px 10px;border:1px solid #cbd5e1;">' + escapeHtml_(staff.Name) + ' (' + escapeHtml_(staffId) + ')</td></tr>' +
      '<tr><td style="padding:6px 10px;border:1px solid #cbd5e1;font-weight:bold;">Leave Type</td><td style="padding:6px 10px;border:1px solid #cbd5e1;">' + escapeHtml_(leaveType) + '</td></tr>' +
      '<tr><td style="padding:6px 10px;border:1px solid #cbd5e1;font-weight:bold;">Dates</td><td style="padding:6px 10px;border:1px solid #cbd5e1;">' + escapeHtml_(fromDate) + ' to ' + escapeHtml_(toDate) + '</td></tr>' +
      '<tr><td style="padding:6px 10px;border:1px solid #cbd5e1;font-weight:bold;">Reason</td><td style="padding:6px 10px;border:1px solid #cbd5e1;">' + escapeHtml_(reason) + '</td></tr>' +
      '<tr><td style="padding:6px 10px;border:1px solid #cbd5e1;font-weight:bold;">Submitted (IST)</td><td style="padding:6px 10px;border:1px solid #cbd5e1;">' + escapeHtml_(submittedAtIst) + '</td></tr>' +
      '</table>' +
      '<p style="color:#64748b;font-size:12px;margin-top:12px;">Open the Admin Panel in your Clinic Attendance web app to approve or reject this request.</p>' +
      '</div>';
    try {
      MailApp.sendEmail({ to: adminEmail, subject: subject, htmlBody: htmlBody });
    } catch (mailErr) {
      Logger.log('Leave notification email failed: ' + mailErr);
    }
  }

  return {
    ok: true,
    message: 'Leave request submitted successfully.',
    request_id: requestId,
    submitted_at_ist: submittedAtIst
  };
}

/* ============================================================================
 * 4. ADMIN ENDPOINT HANDLERS (PASSCODE-AUTHENTICATED)
 * ============================================================================ */

function handleAdminDashboard_(ss, settings) {
  const todayIst = formatIstDate_(new Date());
  const activeStaff = getStaffList_(ss).filter(function (s) {
    return isYes_(s.Active);
  });
  const todayLogs = getLogsForDateMap_(ss, todayIst);

  let presentCount = 0;
  let lateCount = 0;
  let notInCount = 0;
  let missedOutCount = 0;

  const staffRows = activeStaff.map(function (s) {
    const log = todayLogs[s.Staff_ID];
    if (!log) {
      notInCount++;
      return {
        Staff_ID: s.Staff_ID,
        Name: s.Name,
        Role: s.Role,
        In_Time_IST: '',
        Out_Time_IST: '',
        Worked_Hours: '',
        Late_Status: '',
        Late_Minutes: 0,
        Day_Status: 'Not In',
        In_Distance_m: '',
        Out_Distance_m: '',
        GPS_Mode_Used: '',
        In_Selfie_URL: '',
        Out_Selfie_URL: '',
        Admin_Edited: 'NO',
        Admin_Note: ''
      };
    }

    presentCount++;
    if (String(log.Late_Status).trim() === 'Late') {
      lateCount++;
    }
    if (String(log.Day_Status).trim() === 'Missed Out') {
      missedOutCount++;
    }

    return {
      Staff_ID: s.Staff_ID,
      Name: s.Name,
      Role: s.Role,
      In_Time_IST: normalizeTimeStr_(log.In_Time_IST),
      Out_Time_IST: normalizeTimeStr_(log.Out_Time_IST),
      Worked_Hours: log.Worked_Hours,
      Late_Status: log.Late_Status,
      Late_Minutes: Number(log.Late_Minutes || 0),
      Day_Status: log.Day_Status,
      In_Distance_m: log.In_Distance_m,
      Out_Distance_m: log.Out_Distance_m,
      GPS_Mode_Used: log.GPS_Mode_Used,
      In_Selfie_URL: log.In_Selfie_URL,
      Out_Selfie_URL: log.Out_Selfie_URL,
      Admin_Edited: log.Admin_Edited || 'NO',
      Admin_Note: log.Admin_Note || ''
    };
  });

  const leaveSheet = ss.getSheetByName(SHEET_NAMES.LEAVE_REQUESTS);
  const allLeaves = readSheetObjects_(leaveSheet, SHEET_HEADERS.Leave_Requests);
  const pendingLeaves = allLeaves
    .filter(function (l) {
      return String(l.Status).trim() === 'Pending';
    })
    .map(function (l) {
      return {
        Request_ID: l.Request_ID,
        Submitted_At_IST: l.Submitted_At_IST,
        Staff_ID: l.Staff_ID,
        Staff_Name: l.Staff_Name,
        Leave_Type: l.Leave_Type,
        From_Date: normalizeDateStr_(l.From_Date),
        To_Date: normalizeDateStr_(l.To_Date),
        Reason: l.Reason,
        Status: l.Status
      };
    });

  const editableSettings = {};
  EDITABLE_SETTINGS_KEYS.forEach(function (k) {
    editableSettings[k] = settings[k] !== undefined ? settings[k] : '';
  });

  return {
    ok: true,
    today_date_ist: todayIst,
    kpis: {
      total_active: activeStaff.length,
      present: presentCount,
      late: lateCount,
      not_in: notInCount,
      missed_out: missedOutCount
    },
    staff_rows: staffRows,
    pending_leaves: pendingLeaves,
    settings: editableSettings
  };
}

function handleAdminReviewLeave_(ss, settings, payload) {
  const requestId = String(payload.request_id || '').trim();
  const newStatus = String(payload.status || '').trim();
  const remark = String(payload.admin_remark || '').trim();

  if (!requestId) {
    return { ok: false, error: 'request_id is required.' };
  }
  if (newStatus !== 'Approved' && newStatus !== 'Rejected') {
    return { ok: false, error: 'status must be Approved or Rejected.' };
  }

  const leaveSheet = ss.getSheetByName(SHEET_NAMES.LEAVE_REQUESTS);
  const lastRow = leaveSheet.getLastRow();
  if (lastRow <= 1) {
    return { ok: false, error: 'Leave request not found.' };
  }

  const data = leaveSheet.getRange(2, 1, lastRow - 1, SHEET_HEADERS.Leave_Requests.length).getValues();
  for (let i = 0; i < data.length; i++) {
    if (String(data[i][0]).trim() === requestId) {
      const rowNum = i + 2;
      const reviewedAtIst = formatIstTimestamp_(new Date());
      leaveSheet.getRange(rowNum, 9).setValue(newStatus);
      leaveSheet.getRange(rowNum, 10).setValue(reviewedAtIst);
      leaveSheet.getRange(rowNum, 11).setValue(remark);

      const fromDate = normalizeDateStr_(data[i][5]);
      const toDate = normalizeDateStr_(data[i][6]);
      syncMonthlySummaryForDateRange_(ss, fromDate, toDate, settings);

      return {
        ok: true,
        message: 'Leave request marked as ' + newStatus + '.',
        request_id: requestId,
        status: newStatus,
        reviewed_at_ist: reviewedAtIst
      };
    }
  }

  return { ok: false, error: 'Leave request ID not found: ' + requestId };
}

function handleAdminOverrideLog_(ss, settings, payload) {
  const staffId = String(payload.staff_id || '').trim();
  const targetDate = normalizeDateStr_(payload.date);
  const inTime = normalizeTimeStr_(payload.in_time);
  const outTime = normalizeTimeStr_(payload.out_time);
  const adminNote = String(payload.admin_note || '').trim();

  const staff = findStaffById_(ss, staffId);
  if (!staff) {
    return { ok: false, error: 'Staff ID not found: ' + staffId };
  }
  if (!isValidDateStr_(targetDate)) {
    return { ok: false, error: 'Valid Date (YYYY-MM-DD) is required.' };
  }
  if (!inTime) {
    return { ok: false, error: 'In Time (HH:MM) is required for manual correction.' };
  }
  if (outTime && timeToMinutes_(outTime) <= timeToMinutes_(inTime)) {
    return { ok: false, error: 'Out Time must be later than In Time.' };
  }
  if (!adminNote) {
    return { ok: false, error: 'Mandatory Admin Note/Reason is required.' };
  }

  const effectiveShiftStart = normalizeTimeStr_(staff.Custom_Shift_Start) || normalizeTimeStr_(settings.Shift_Start) || '10:00';
  const graceMinutes = numSetting_(settings.Grace_Minutes, 15);
  const lateCalc = calculateLate_(inTime, effectiveShiftStart, graceMinutes);

  let workedHours = '';
  let dayStatus = 'Punched In';
  const todayIst = formatIstDate_(new Date());

  if (outTime) {
    workedHours = calculateWorkedHours_(inTime, outTime);
    dayStatus = deriveDayStatus_(workedHours, settings);
  } else if (targetDate < todayIst) {
    dayStatus = 'Missed Out';
  }

  const logsSheet = ss.getSheetByName(SHEET_NAMES.DAILY_LOGS);
  const existing = findLogRowForStaffDate_(logsSheet, targetDate, staffId);

  if (existing) {
    const rowNum = existing.rowIndex;
    logsSheet.getRange(rowNum, 5).setNumberFormat('@').setValue(inTime);
    logsSheet.getRange(rowNum, 6).setNumberFormat('@').setValue(outTime);
    logsSheet.getRange(rowNum, 7).setValue(workedHours);
    logsSheet.getRange(rowNum, 8).setValue(lateCalc.lateStatus);
    logsSheet.getRange(rowNum, 9).setValue(lateCalc.lateMinutes);
    logsSheet.getRange(rowNum, 10).setValue(dayStatus);
    logsSheet.getRange(rowNum, 18).setValue('YES');
    logsSheet.getRange(rowNum, 19).setValue(adminNote);
  } else {
    const logId = 'LOG-ADM-' + Utilities.formatDate(new Date(), IST_TIMEZONE, 'yyyyMMdd-HHmmss') + '-' + staffId;
    const newRow = [
      logId,
      targetDate,
      staffId,
      staff.Name,
      inTime,
      outTime,
      workedHours,
      lateCalc.lateStatus,
      lateCalc.lateMinutes,
      dayStatus,
      '',
      '',
      'ADMIN_OVERRIDE',
      outTime ? 'ADMIN_OVERRIDE' : '',
      'ADMIN',
      '',
      '',
      'YES',
      adminNote
    ];
    const nextRow = logsSheet.getLastRow() + 1;
    logsSheet.getRange(nextRow, 2).setNumberFormat('@');
    logsSheet.getRange(nextRow, 5, 1, 2).setNumberFormat('@');
    logsSheet.getRange(nextRow, 1, 1, SHEET_HEADERS.Daily_Logs.length).setValues([newRow]);
  }

  syncMonthlySummary(ss, targetDate.slice(0, 7), settings);

  return {
    ok: true,
    message: 'Attendance log updated for ' + staff.Name + ' on ' + targetDate + '.',
    day_status: dayStatus,
    worked_hours: workedHours,
    late_status: lateCalc.lateStatus,
    late_minutes: lateCalc.lateMinutes
  };
}

function handleAdminUpdateSettings_(ss, payload) {
  const incoming = payload.settings;
  if (!incoming || typeof incoming !== 'object') {
    return { ok: false, error: 'settings object is required.' };
  }

  // Validate incoming values before writing
  for (let i = 0; i < EDITABLE_SETTINGS_KEYS.length; i++) {
    const key = EDITABLE_SETTINGS_KEYS[i];
    if (!Object.prototype.hasOwnProperty.call(incoming, key)) {
      continue;
    }
    const raw = String(incoming[key]).trim();
    if (key === 'Allowed_Radius_Meters') {
      const n = Number(raw);
      if (!isFinite(n) || n < 10) {
        return { ok: false, error: 'Allowed Radius must be at least 10 meters.' };
      }
    } else if (key === 'Grace_Minutes') {
      const n = Number(raw);
      if (!isFinite(n) || n < 0) {
        return { ok: false, error: 'Grace Minutes cannot be negative.' };
      }
    } else if (key === 'Clinic_Lat') {
      const n = Number(raw);
      if (raw === '' || !isFinite(n) || n < -90 || n > 90) {
        return { ok: false, error: 'Clinic Latitude must be between -90 and 90.' };
      }
    } else if (key === 'Clinic_Lng') {
      const n = Number(raw);
      if (raw === '' || !isFinite(n) || n < -180 || n > 180) {
        return { ok: false, error: 'Clinic Longitude must be between -180 and 180.' };
      }
    } else if ((key === 'Shift_Start' || key === 'Shift_End') && !normalizeTimeStr_(raw)) {
      return { ok: false, error: key + ' must be in HH:MM format.' };
    }
  }

  const updatedKeys = [];
  EDITABLE_SETTINGS_KEYS.forEach(function (key) {
    if (Object.prototype.hasOwnProperty.call(incoming, key)) {
      let val = String(incoming[key]).trim();
      if (key === 'GPS_Test_Mode') {
        val = val.toUpperCase() === 'OFF' ? 'OFF' : 'ON';
      }
      if (key === 'Selfie_Required') {
        val = val.toUpperCase() === 'NO' ? 'NO' : 'YES';
      }
      if (key === 'Shift_Start' || key === 'Shift_End') {
        val = normalizeTimeStr_(val);
      }
      setSettingValue_(ss, key, val);
      updatedKeys.push(key);
    }
  });

  return {
    ok: true,
    message: 'Settings saved successfully.',
    updated_keys: updatedKeys
  };
}

function handleAdminMonthlySummary_(ss, settings, payload) {
  const month = String(payload.month || '').trim() || formatIstMonth_(new Date());
  if (!/^\d{4}-\d{2}$/.test(month)) {
    return { ok: false, error: 'Month must be in YYYY-MM format.' };
  }

  const summaryRows = syncMonthlySummary(ss, month, settings);
  return {
    ok: true,
    month: month,
    summary: summaryRows
  };
}

function handleAdminAddStaff_(ss, payload) {
  const name = String(payload.name || '').trim();
  const role = String(payload.role || '').trim();
  const phone = String(payload.phone || '').trim();
  const customShiftStart = normalizeTimeStr_(payload.custom_shift_start);
  const customWeekOff = String(payload.custom_week_off || '').trim() || 'Sunday';
  const optionalPin = String(payload.optional_pin || '').trim();
  let staffId = String(payload.staff_id || '').trim().toUpperCase();

  if (!name) {
    return { ok: false, error: 'Staff Name is required.' };
  }

  const staffList = getStaffList_(ss);
  if (!staffId) {
    let maxNum = 0;
    staffList.forEach(function (s) {
      const m = /^STF(\d+)$/i.exec(String(s.Staff_ID).trim());
      if (m) {
        maxNum = Math.max(maxNum, Number(m[1]));
      }
    });
    staffId = 'STF' + String(maxNum + 1).padStart(3, '0');
  } else {
    const duplicate = staffList.some(function (s) {
      return String(s.Staff_ID).trim().toUpperCase() === staffId;
    });
    if (duplicate) {
      return { ok: false, error: 'Staff ID already exists: ' + staffId };
    }
  }

  const staffSheet = ss.getSheetByName(SHEET_NAMES.STAFF);
  const nextRow = staffSheet.getLastRow() + 1;
  const newRow = [
    staffId,
    name,
    role || 'Staff',
    phone,
    'YES',
    customShiftStart,
    customWeekOff,
    optionalPin
  ];

  staffSheet.getRange(nextRow, 1, 1, SHEET_HEADERS.Staff.length).setNumberFormat('@').setValues([newRow]);
  syncMonthlySummary(ss, formatIstMonth_(new Date()));

  return {
    ok: true,
    message: 'Added staff member ' + name + ' (' + staffId + ').',
    staff: {
      Staff_ID: staffId,
      Name: name,
      Role: role || 'Staff',
      Has_PIN: optionalPin.length > 0
    }
  };
}

/* ============================================================================
 * 5. MONTHLY SUMMARY & PAYROLL CALCULATOR
 * ============================================================================ */

/**
 * Computes monthly attendance summary for YYYY-MM and syncs Monthly_Summary tab in-place.
 */
function syncMonthlySummary(ss, monthStr, settings) {
  const spreadsheet = ss || SpreadsheetApp.getActiveSpreadsheet();
  const cfg = settings || getSettingsMap_(spreadsheet);
  const month = monthStr || formatIstMonth_(new Date());

  const latesPerHalfDay = Math.max(1, numSetting_(cfg.Lates_Per_Half_Day, 3));
  const activeStaff = getStaffList_(spreadsheet).filter(function (s) {
    return isYes_(s.Active);
  });

  const logsSheet = spreadsheet.getSheetByName(SHEET_NAMES.DAILY_LOGS);
  const allLogs = readSheetObjects_(logsSheet, SHEET_HEADERS.Daily_Logs);
  const monthLogs = allLogs.filter(function (log) {
    return normalizeDateStr_(log.Date).indexOf(month + '-') === 0;
  });

  const leaveSheet = spreadsheet.getSheetByName(SHEET_NAMES.LEAVE_REQUESTS);
  const allLeaves = readSheetObjects_(leaveSheet, SHEET_HEADERS.Leave_Requests);
  const approvedLeaves = allLeaves.filter(function (l) {
    return String(l.Status).trim() === 'Approved';
  });

  const summary = activeStaff.map(function (staff) {
    const staffLogs = monthLogs.filter(function (l) {
      return String(l.Staff_ID).trim() === staff.Staff_ID;
    });

    let presentFull = 0;
    let halfDays = 0;
    let shortDays = 0;
    let missedOut = 0;
    let lateCount = 0;
    let totalWorkedHours = 0;

    staffLogs.forEach(function (l) {
      const status = String(l.Day_Status).trim();
      if (status === 'Present') {
        presentFull++;
      } else if (status === 'Half Day') {
        halfDays++;
      } else if (status === 'Short') {
        shortDays++;
      } else if (status === 'Missed Out') {
        missedOut++;
      }

      if (String(l.Late_Status).trim() === 'Late') {
        lateCount++;
      }

      const hrs = Number(l.Worked_Hours || 0);
      if (!isNaN(hrs)) {
        totalWorkedHours += hrs;
      }
    });

    const latePenaltyDays = Math.floor(lateCount / latesPerHalfDay) * 0.5;
    const approvedLeaveDays = countApprovedLeaveDaysInMonth_(approvedLeaves, staff.Staff_ID, month);
    const payableDays = Math.max(0, presentFull + halfDays * 0.5 - latePenaltyDays);

    return {
      Month: month,
      Staff_ID: staff.Staff_ID,
      Staff_Name: staff.Name,
      Present_Full: presentFull,
      Half_Days: halfDays,
      Short_Days: shortDays,
      Missed_Out: missedOut,
      Late_Count: lateCount,
      Late_Penalty_Days: round2_(latePenaltyDays),
      Approved_Leaves: round2_(approvedLeaveDays),
      Total_Worked_Hours: round2_(totalWorkedHours),
      Payable_Days: round2_(payableDays)
    };
  });

  syncMonthlySummarySheet_(spreadsheet, month, summary);
  return summary;
}

function getMonthlySummary(ss, settings, monthStr) {
  return syncMonthlySummary(ss, monthStr, settings);
}

function syncMonthlySummaryForDateRange_(ss, fromDateStr, toDateStr, settings) {
  if (!isValidDateStr_(fromDateStr) || !isValidDateStr_(toDateStr)) {
    syncMonthlySummary(ss, formatIstMonth_(new Date()), settings);
    return;
  }
  const startMonth = fromDateStr.slice(0, 7);
  const endMonth = toDateStr.slice(0, 7);
  const startParts = startMonth.split('-').map(Number);
  const endParts = endMonth.split('-').map(Number);

  let y = startParts[0];
  let m = startParts[1];
  const endY = endParts[0];
  const endM = endParts[1];

  let safety = 0;
  while ((y < endY || (y === endY && m <= endM)) && safety < 24) {
    const ym = String(y).padStart(4, '0') + '-' + String(m).padStart(2, '0');
    syncMonthlySummary(ss, ym, settings);
    m++;
    if (m > 12) {
      m = 1;
      y++;
    }
    safety++;
  }
}

function syncMonthlySummarySheet_(ss, month, summaryRows) {
  const sheet = ss.getSheetByName(SHEET_NAMES.MONTHLY_SUMMARY);
  const existing = readSheetObjects_(sheet, SHEET_HEADERS.Monthly_Summary);
  const keptRows = existing
    .filter(function (r) {
      return normalizeMonthStr_(r.Month) !== month;
    })
    .map(function (r) {
      return [
        normalizeMonthStr_(r.Month),
        String(r.Staff_ID || '').trim(),
        r.Staff_Name,
        Number(r.Present_Full || 0),
        Number(r.Half_Days || 0),
        Number(r.Short_Days || 0),
        Number(r.Missed_Out || 0),
        Number(r.Late_Count || 0),
        Number(r.Late_Penalty_Days || 0),
        Number(r.Approved_Leaves || 0),
        Number(r.Total_Worked_Hours || 0),
        Number(r.Payable_Days || 0)
      ];
    });

  const newRows = summaryRows.map(function (r) {
    return [
      r.Month,
      r.Staff_ID,
      r.Staff_Name,
      r.Present_Full,
      r.Half_Days,
      r.Short_Days,
      r.Missed_Out,
      r.Late_Count,
      r.Late_Penalty_Days,
      r.Approved_Leaves,
      r.Total_Worked_Hours,
      r.Payable_Days
    ];
  });

  const combined = keptRows.concat(newRows);
  const lastRow = sheet.getLastRow();
  if (lastRow > 1) {
    sheet.getRange(2, 1, lastRow - 1, SHEET_HEADERS.Monthly_Summary.length).clearContent();
  }
  if (combined.length > 0) {
    sheet.getRange(2, 1, combined.length, 2).setNumberFormat('@');
    sheet.getRange(2, 1, combined.length, SHEET_HEADERS.Monthly_Summary.length).setValues(combined);
  }
}

function countApprovedLeaveDaysInMonth_(approvedLeaves, staffId, monthStr) {
  const parts = monthStr.split('-');
  const year = Number(parts[0]);
  const monthIdx = Number(parts[1]) - 1;
  const monthStart = new Date(Date.UTC(year, monthIdx, 1));
  const monthEnd = new Date(Date.UTC(year, monthIdx + 1, 0));

  let total = 0;
  approvedLeaves.forEach(function (l) {
    if (String(l.Staff_ID).trim() !== staffId) {
      return;
    }
    const fromStr = normalizeDateStr_(l.From_Date);
    const toStr = normalizeDateStr_(l.To_Date);
    if (!isValidDateStr_(fromStr) || !isValidDateStr_(toStr)) {
      return;
    }

    const fromDate = parseYmdUtc_(fromStr);
    const toDate = parseYmdUtc_(toStr);
    const start = fromDate > monthStart ? fromDate : monthStart;
    const end = toDate < monthEnd ? toDate : monthEnd;

    if (end >= start) {
      const days = Math.floor((end.getTime() - start.getTime()) / 86400000) + 1;
      const weight = String(l.Leave_Type).trim() === 'Half Day' ? 0.5 : 1;
      total += days * weight;
    }
  });

  return total;
}

/* ============================================================================
 * 6. AUTOMATED TIME-DRIVEN TRIGGER HANDLERS
 * ============================================================================ */

/**
 * Daily around 10:45 AM IST (skips Default_Week_Off).
 */
function sendDailyMorningSummary() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const settings = getSettingsMap_(ss);
  const now = new Date();
  const todayIst = formatIstDate_(now);
  const dayName = Utilities.formatDate(now, IST_TIMEZONE, 'EEEE');
  const defaultWeekOff = String(settings.Default_Week_Off || 'Sunday').trim();

  if (dayName.toLowerCase() === defaultWeekOff.toLowerCase()) {
    Logger.log('Skipping morning summary on Default_Week_Off: ' + dayName);
    return;
  }

  const adminEmail = getValidAdminEmail_(settings);
  if (!adminEmail) {
    Logger.log('Admin_Email is not configured; skipping morning summary.');
    return;
  }

  const activeStaff = getStaffList_(ss).filter(function (s) {
    return isYes_(s.Active);
  });
  const todayLogs = getLogsForDateMap_(ss, todayIst);

  let presentCount = 0;
  const lateList = [];
  const notInList = [];

  activeStaff.forEach(function (s) {
    const log = todayLogs[s.Staff_ID];
    if (log && log.In_Time_IST) {
      presentCount++;
      if (String(log.Late_Status).trim() === 'Late') {
        lateList.push(s.Name + ' (' + normalizeTimeStr_(log.In_Time_IST) + ', +' + Number(log.Late_Minutes || 0) + ' min)');
      }
    } else {
      notInList.push(s.Name + ' (' + s.Staff_ID + ')');
    }
  });

  const leaveSheet = ss.getSheetByName(SHEET_NAMES.LEAVE_REQUESTS);
  const pendingCount = readSheetObjects_(leaveSheet, SHEET_HEADERS.Leave_Requests).filter(function (l) {
    return String(l.Status).trim() === 'Pending';
  }).length;

  const clinicTitle = getClinicTitle_(settings);
  const subject = '[' + clinicTitle + '] Morning Attendance Summary — ' + todayIst;

  const htmlBody =
    '<div style="font-family:Arial,sans-serif;color:#1e293b;max-width:600px;">' +
    '<h2 style="color:#0f766e;margin-bottom:4px;">' + escapeHtml_(clinicTitle) + '</h2>' +
    '<p style="color:#64748b;margin-top:0;">Morning Attendance Summary for <strong>' + escapeHtml_(todayIst) + ' (' + escapeHtml_(dayName) + ')</strong></p>' +
    '<table style="border-collapse:collapse;width:100%;margin:12px 0;">' +
    '<tr><td style="padding:8px 12px;border:1px solid #cbd5e1;background:#f0fdfa;"><strong>Present (Punched In)</strong></td><td style="padding:8px 12px;border:1px solid #cbd5e1;">' + presentCount + ' / ' + activeStaff.length + '</td></tr>' +
    '<tr><td style="padding:8px 12px;border:1px solid #cbd5e1;background:#fffbeb;"><strong>Late Arrivals</strong></td><td style="padding:8px 12px;border:1px solid #cbd5e1;">' + lateList.length + '</td></tr>' +
    '<tr><td style="padding:8px 12px;border:1px solid #cbd5e1;background:#fef2f2;"><strong>Not Punched In</strong></td><td style="padding:8px 12px;border:1px solid #cbd5e1;">' + notInList.length + '</td></tr>' +
    '<tr><td style="padding:8px 12px;border:1px solid #cbd5e1;background:#f8fafc;"><strong>Pending Leave Requests</strong></td><td style="padding:8px 12px;border:1px solid #cbd5e1;">' + pendingCount + '</td></tr>' +
    '</table>' +
    '<h3 style="color:#b45309;margin-bottom:4px;">Late Staff</h3>' +
    (lateList.length ? '<ul><li>' + lateList.map(escapeHtml_).join('</li><li>') + '</li></ul>' : '<p style="color:#64748b;">None today.</p>') +
    '<h3 style="color:#b91c1c;margin-bottom:4px;">Not Punched In Yet</h3>' +
    (notInList.length ? '<ul><li>' + notInList.map(escapeHtml_).join('</li><li>') + '</li></ul>' : '<p style="color:#0f766e;">All active staff have punched in.</p>') +
    '</div>';

  try {
    MailApp.sendEmail({ to: adminEmail, subject: subject, htmlBody: htmlBody });
  } catch (mailErr) {
    Logger.log('Morning summary email failed: ' + mailErr);
  }
}

/**
 * Daily around 9:30 PM IST: flags rows with In_Time_IST present and Out_Time_IST empty.
 */
function flagMissedPunchOuts() {
  const lock = LockService.getScriptLock();
  let lockAcquired = false;

  try {
    lock.waitLock(15000);
    lockAcquired = true;

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const settings = getSettingsMap_(ss);
    const todayIst = formatIstDate_(new Date());

    const logsSheet = ss.getSheetByName(SHEET_NAMES.DAILY_LOGS);
    const lastRow = logsSheet.getLastRow();
    const missedStaff = [];

    if (lastRow > 1) {
      const values = logsSheet.getRange(2, 1, lastRow - 1, SHEET_HEADERS.Daily_Logs.length).getValues();
      for (let i = 0; i < values.length; i++) {
        const rowDate = normalizeDateStr_(values[i][1]);
        const inTime = normalizeTimeStr_(values[i][4]);
        const outTime = normalizeTimeStr_(values[i][5]);

        if (rowDate === todayIst && inTime && !outTime) {
          const rowNum = i + 2;
          logsSheet.getRange(rowNum, 10).setValue('Missed Out');
          missedStaff.push(String(values[i][3]) + ' (' + String(values[i][2]) + ') — In: ' + inTime + ' IST');
        }
      }
    }

    // Always sync current month summary inside lock
    syncMonthlySummary(ss, todayIst.slice(0, 7), settings);

    const adminEmail = getValidAdminEmail_(settings);
    if (missedStaff.length > 0 && adminEmail) {
      const clinicTitle = getClinicTitle_(settings);
      const subject = '[' + clinicTitle + '] Missed Punch-Out Alert — ' + todayIst;
      const htmlBody =
        '<div style="font-family:Arial,sans-serif;color:#1e293b;max-width:560px;">' +
        '<h2 style="color:#b91c1c;margin-bottom:6px;">' + escapeHtml_(clinicTitle) + ' — Missed Punch-Out Alert</h2>' +
        '<p>The following staff punched in on <strong>' + escapeHtml_(todayIst) + '</strong> but did not punch out, and were marked <strong>Missed Out</strong>:</p>' +
        '<ul><li>' + missedStaff.map(escapeHtml_).join('</li><li>') + '</li></ul>' +
        '<p style="color:#64748b;font-size:12px;">You can manually correct their Out Time from the Admin Panel.</p>' +
        '</div>';

      try {
        MailApp.sendEmail({ to: adminEmail, subject: subject, htmlBody: htmlBody });
      } catch (mailErr) {
        Logger.log('Missed punch-out email failed: ' + mailErr);
      }
    }
  } finally {
    if (lockAcquired) {
      lock.releaseLock();
    }
  }
}

/**
 * Weekly (Sunday 2:15 AM IST): trashes selfies older than Selfie_Retention_Days.
 */
function cleanupOldSelfies() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const settings = getSettingsMap_(ss);
  const folderId = String(settings.Selfie_Folder_ID || '').trim();
  const retentionDays = Math.max(1, Number(settings.Selfie_Retention_Days || 90));

  if (!folderId) {
    return;
  }

  let folder;
  try {
    folder = DriveApp.getFolderById(folderId);
  } catch (err) {
    Logger.log('Selfie folder not accessible: ' + err);
    return;
  }

  const cutoffMs = Date.now() - retentionDays * 86400000;
  const files = folder.getFiles();
  let trashedCount = 0;

  while (files.hasNext()) {
    const file = files.next();
    if (!file.isTrashed() && file.getDateCreated().getTime() < cutoffMs) {
      file.setTrashed(true);
      trashedCount++;
    }
  }

  Logger.log('Selfie cleanup complete. Files moved to trash: ' + trashedCount);
}

/* ============================================================================
 * 7. INTERNAL HELPERS
 * ============================================================================ */

function getSettingsMap_(ss) {
  const sheet = ss.getSheetByName(SHEET_NAMES.SETTINGS);
  const map = {};
  if (!sheet || sheet.getLastRow() <= 1) {
    return map;
  }
  const rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, 2).getValues();
  rows.forEach(function (r) {
    const key = String(r[0] || '').trim();
    if (key) {
      const rawVal = r[1];
      if (isDateObj_(rawVal)) {
        if (key === 'Shift_Start' || key === 'Shift_End') {
          map[key] = normalizeTimeStr_(rawVal);
        } else {
          map[key] = normalizeDateStr_(rawVal);
        }
      } else {
        map[key] = String(rawVal !== null && rawVal !== undefined ? rawVal : '').trim();
      }
    }
  });
  return map;
}

function setSettingValue_(ss, key, value) {
  const sheet = ss.getSheetByName(SHEET_NAMES.SETTINGS);
  const lastRow = sheet.getLastRow();
  if (lastRow > 1) {
    const keys = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
    for (let i = 0; i < keys.length; i++) {
      if (String(keys[i][0]).trim() === key) {
        sheet.getRange(i + 2, 2).setNumberFormat('@').setValue(String(value));
        return;
      }
    }
  }
  const nextRow = lastRow + 1;
  sheet.getRange(nextRow, 1, 1, 3).setNumberFormat('@').setValues([[key, String(value), '']]);
}

function getClinicTitle_(settings) {
  const title = String(settings.Clinic_Title || '').trim();
  return title || 'Clinic Staff Attendance';
}

function getValidAdminEmail_(settings) {
  const email = String(settings.Admin_Email || '').trim();
  if (!email || email === 'replace-with-admin@gmail.com' || email.indexOf('@') === -1) {
    return '';
  }
  return email;
}

function getStaffList_(ss) {
  const sheet = ss.getSheetByName(SHEET_NAMES.STAFF);
  return readSheetObjects_(sheet, SHEET_HEADERS.Staff).map(function (s) {
    return {
      Staff_ID: String(s.Staff_ID || '').trim(),
      Name: String(s.Name || '').trim(),
      Role: String(s.Role || '').trim(),
      Phone: String(s.Phone || '').trim(),
      Active: String(s.Active || '').trim(),
      Custom_Shift_Start: normalizeTimeStr_(s.Custom_Shift_Start),
      Custom_Week_Off: String(s.Custom_Week_Off || '').trim(),
      Optional_PIN: String(s.Optional_PIN || '').trim()
    };
  });
}

function findActiveStaff_(ss, staffId) {
  const list = getStaffList_(ss);
  for (let i = 0; i < list.length; i++) {
    if (list[i].Staff_ID === staffId && isYes_(list[i].Active)) {
      return list[i];
    }
  }
  return null;
}

function findStaffById_(ss, staffId) {
  const list = getStaffList_(ss);
  for (let i = 0; i < list.length; i++) {
    if (list[i].Staff_ID === staffId) {
      return list[i];
    }
  }
  return null;
}

function getLogsForDateMap_(ss, dateStr) {
  const sheet = ss.getSheetByName(SHEET_NAMES.DAILY_LOGS);
  const rows = readSheetObjects_(sheet, SHEET_HEADERS.Daily_Logs);
  const map = {};
  rows.forEach(function (r) {
    if (normalizeDateStr_(r.Date) === dateStr) {
      map[String(r.Staff_ID).trim()] = {
        Log_ID: r.Log_ID,
        Date: normalizeDateStr_(r.Date),
        Staff_ID: String(r.Staff_ID).trim(),
        Staff_Name: r.Staff_Name,
        In_Time_IST: normalizeTimeStr_(r.In_Time_IST),
        Out_Time_IST: normalizeTimeStr_(r.Out_Time_IST),
        Worked_Hours: r.Worked_Hours,
        Late_Status: r.Late_Status,
        Late_Minutes: r.Late_Minutes,
        Day_Status: r.Day_Status,
        In_Distance_m: r.In_Distance_m,
        Out_Distance_m: r.Out_Distance_m,
        In_Coords: r.In_Coords,
        Out_Coords: r.Out_Coords,
        GPS_Mode_Used: r.GPS_Mode_Used,
        In_Selfie_URL: r.In_Selfie_URL,
        Out_Selfie_URL: r.Out_Selfie_URL,
        Admin_Edited: r.Admin_Edited,
        Admin_Note: r.Admin_Note
      };
    }
  });
  return map;
}

function findLogRowForStaffDate_(logsSheet, dateStr, staffId) {
  const lastRow = logsSheet.getLastRow();
  if (lastRow <= 1) {
    return null;
  }
  const values = logsSheet.getRange(2, 1, lastRow - 1, SHEET_HEADERS.Daily_Logs.length).getValues();
  for (let i = 0; i < values.length; i++) {
    const rowDate = normalizeDateStr_(values[i][1]);
    const rowStaffId = String(values[i][2]).trim();
    if (rowDate === dateStr && rowStaffId === staffId) {
      const obj = {};
      SHEET_HEADERS.Daily_Logs.forEach(function (h, idx) {
        obj[h] = values[i][idx];
      });
      obj.Date = rowDate;
      obj.Staff_ID = rowStaffId;
      obj.In_Time_IST = normalizeTimeStr_(obj.In_Time_IST);
      obj.Out_Time_IST = normalizeTimeStr_(obj.Out_Time_IST);
      return { rowIndex: i + 2, data: obj };
    }
  }
  return null;
}

function readSheetObjects_(sheet, headers) {
  if (!sheet || sheet.getLastRow() <= 1) {
    return [];
  }
  const values = sheet.getRange(2, 1, sheet.getLastRow() - 1, headers.length).getValues();
  const out = [];
  values.forEach(function (row) {
    const hasAny = row.some(function (cell) {
      return cell !== '' && cell !== null && cell !== undefined;
    });
    if (!hasAny) {
      return;
    }
    const obj = {};
    headers.forEach(function (h, idx) {
      obj[h] = row[idx];
    });
    out.push(obj);
  });
  return out;
}

function validateGps_(settings, rawLat, rawLng) {
  if (
    typeof rawLat === 'boolean' ||
    typeof rawLng === 'boolean' ||
    rawLat === '' ||
    rawLng === '' ||
    rawLat === null ||
    rawLng === null ||
    rawLat === undefined ||
    rawLng === undefined
  ) {
    return { ok: false, error: 'Valid GPS coordinates are required. Please enable location access.' };
  }
  const lat = Number(rawLat);
  const lng = Number(rawLng);
  if (!isFinite(lat) || !isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    return { ok: false, error: 'Valid GPS coordinates are required. Please enable location access.' };
  }

  const clinicLat = numSetting_(settings.Clinic_Lat, 0);
  const clinicLng = numSetting_(settings.Clinic_Lng, 0);
  const allowedMeters = numSetting_(settings.Allowed_Radius_Meters, 100);
  const testMode = String(settings.GPS_Test_Mode || 'ON').toUpperCase() === 'ON';
  const distanceMeters = Math.round(haversineMeters_(lat, lng, clinicLat, clinicLng));

  if (!testMode && distanceMeters > allowedMeters) {
    return {
      ok: false,
      error: 'Outside clinic radius (' + distanceMeters + 'm away; allowed ' + allowedMeters + 'm). Please move closer to the clinic.'
    };
  }

  return {
    ok: true,
    distanceMeters: distanceMeters,
    coordsStr: lat.toFixed(6) + ',' + lng.toFixed(6),
    gpsMode: testMode ? 'TEST_ON' : 'STRICT'
  };
}

function haversineMeters_(lat1, lon1, lat2, lon2) {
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

function isValidSelfieBase64_(input) {
  const str = String(input || '').trim();
  const match = /^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=\s]+)$/i.exec(str);
  if (!match) {
    return false;
  }
  const b64 = match[2].replace(/\s+/g, '');
  // Require non-trivial base64 payload (~>= 64 bytes)
  return b64.length >= 88;
}

function numSetting_(val, fallback) {
  if (val === '' || val === null || val === undefined) {
    return fallback;
  }
  const n = Number(val);
  return isFinite(n) ? n : fallback;
}

function saveSelfieToDrive_(ss, settings, base64Input, fileName) {
  let folderId = String(settings.Selfie_Folder_ID || '').trim();
  if (!folderId) {
    folderId = ensureSelfieFolder_(ss);
    setSettingValue_(ss, 'Selfie_Folder_ID', folderId);
  }

  const cleanBase64 = base64Input.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');
  const bytes = Utilities.base64Decode(cleanBase64);
  const blob = Utilities.newBlob(bytes, 'image/jpeg', fileName);

  const folder = DriveApp.getFolderById(folderId);
  const file = folder.createFile(blob);

  try {
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  } catch (shareErr) {
    // Workspace domain policies may restrict ANYONE_WITH_LINK; file URL remains accessible to owner/admin
    Logger.log('Could not set public link sharing on selfie: ' + shareErr);
  }

  return 'https://drive.google.com/file/d/' + file.getId() + '/view';
}

/**
 * Computes Late_Status and Late_Minutes against Shift_Start + Grace_Minutes.
 * Once inTime exceeds (shiftStart + graceMinutes), Late_Minutes reports
 * minutes past shiftStart so staff & HR see exact lateness.
 */
function calculateLate_(inTimeStr, shiftStartStr, graceMinutes) {
  const inMins = timeToMinutes_(inTimeStr);
  const shiftMins = timeToMinutes_(shiftStartStr);
  const cutoffMins = shiftMins + Math.max(0, Number(graceMinutes || 0));

  if (inMins > cutoffMins) {
    return {
      lateStatus: 'Late',
      lateMinutes: inMins - shiftMins
    };
  }
  return {
    lateStatus: 'On Time',
    lateMinutes: 0
  };
}

function calculateWorkedHours_(inTimeStr, outTimeStr) {
  const inMins = timeToMinutes_(inTimeStr);
  const outMins = timeToMinutes_(outTimeStr);
  if (outMins <= inMins) {
    return 0;
  }
  return round2_((outMins - inMins) / 60);
}

function deriveDayStatus_(workedHours, settings) {
  const fullMin = numSetting_(settings.Full_Day_Min_Hours, 7.5);
  const halfMin = numSetting_(settings.Half_Day_Min_Hours, 4.0);
  if (workedHours >= fullMin) {
    return 'Present';
  }
  if (workedHours >= halfMin) {
    return 'Half Day';
  }
  return 'Short';
}

function formatIstDate_(date) {
  return Utilities.formatDate(date, IST_TIMEZONE, 'yyyy-MM-dd');
}

function formatIstMonth_(date) {
  return Utilities.formatDate(date, IST_TIMEZONE, 'yyyy-MM');
}

function formatIstTime_(date) {
  return Utilities.formatDate(date, IST_TIMEZONE, 'HH:mm');
}

function formatIstTimeSeconds_(date) {
  return Utilities.formatDate(date, IST_TIMEZONE, 'HH:mm:ss');
}

function formatIstTimestamp_(date) {
  return Utilities.formatDate(date, IST_TIMEZONE, 'yyyy-MM-dd HH:mm:ss');
}

function isDateObj_(val) {
  return Boolean(val) && (val instanceof Date || Object.prototype.toString.call(val) === '[object Date]');
}

function normalizeDateStr_(val) {
  if (!val) {
    return '';
  }
  if (isDateObj_(val)) {
    return isNaN(val.getTime()) ? '' : Utilities.formatDate(val, IST_TIMEZONE, 'yyyy-MM-dd');
  }
  const str = String(val).trim();
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(str);
  return match ? match[1] : str;
}

function normalizeMonthStr_(val) {
  if (!val) {
    return '';
  }
  if (isDateObj_(val)) {
    return isNaN(val.getTime()) ? '' : Utilities.formatDate(val, IST_TIMEZONE, 'yyyy-MM');
  }
  const str = String(val).trim();
  const match = /^(\d{4}-\d{2})/.exec(str);
  return match ? match[1] : str;
}

function normalizeTimeStr_(val) {
  if (val === '' || val === null || val === undefined) {
    return '';
  }
  if (isDateObj_(val)) {
    return isNaN(val.getTime()) ? '' : Utilities.formatDate(val, IST_TIMEZONE, 'HH:mm');
  }
  const str = String(val).trim();
  const match = /^(\d{1,2}):(\d{2})/.exec(str);
  if (!match) {
    return '';
  }
  return match[1].padStart(2, '0') + ':' + match[2];
}

function timeToMinutes_(hhmm) {
  const parts = normalizeTimeStr_(hhmm).split(':');
  if (parts.length !== 2) {
    return 0;
  }
  return Number(parts[0]) * 60 + Number(parts[1]);
}

function isValidDateStr_(str) {
  const s = String(str || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    return false;
  }
  const p = s.split('-').map(Number);
  const d = new Date(Date.UTC(p[0], p[1] - 1, p[2]));
  return d.getUTCFullYear() === p[0] && d.getUTCMonth() === p[1] - 1 && d.getUTCDate() === p[2];
}

function parseYmdUtc_(ymd) {
  const p = ymd.split('-');
  return new Date(Date.UTC(Number(p[0]), Number(p[1]) - 1, Number(p[2])));
}

function isYes_(val) {
  const s = String(val || '').trim().toUpperCase();
  return s === 'YES' || s === 'TRUE' || s === '1' || s === 'ON';
}

function round2_(num) {
  return Math.round(Number(num) * 100) / 100;
}

function escapeHtml_(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
