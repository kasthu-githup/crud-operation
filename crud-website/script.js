/**
 * Meridian CRUD Management — Vanilla JavaScript + Firebase Realtime Database
 * Connects HTML5/CSS3 CRUD dashboard to Firebase project crud-operations-61a3e
 * using the Firebase v13.5.0 Modular CDN SDK, with resilient timeout guards
 * and optional LocalStorage fallback if Realtime Database is unreachable.
 */

import { initializeApp } from "https://www.gstatic.com/firebasejs/13.5.0/firebase-app.js";
import {
  getDatabase,
  ref,
  set,
  update,
  remove,
  get,
  onValue,
  serverTimestamp,
} from "https://www.gstatic.com/firebasejs/13.5.0/firebase-database.js";

/* --------------------------------------------------------------------------
   Firebase Initialization (Realtime Database)
   -------------------------------------------------------------------------- */
const firebaseConfig = {
  apiKey: "AIzaSyBZQFHjWzpUpM7o4plNeD__7EaHOneX8KE",
  authDomain: "crud-operations-61a3e.firebaseapp.com",
  databaseURL:
    "https://crud-operations-61a3e-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "crud-operations-61a3e",
  storageBucket: "crud-operations-61a3e.firebasestorage.app",
  messagingSenderId: "996900625516",
  appId: "1:996900625516:web:f98c51b88d40d952bf8c49",
  measurementId: "G-N8XZEZ934F",
};

const app = initializeApp(firebaseConfig);
const db = getDatabase(app);

const RECORDS_PATH = "records";
const LOCAL_STORAGE_KEY = "meridian_crud_records_v1";
const LOCAL_SEQ_KEY = "meridian_crud_next_seq_v1";

const OperationType = Object.freeze({
  CREATE: "create",
  UPDATE: "update",
  DELETE: "delete",
  LIST: "list",
  GET: "get",
  WRITE: "write",
});

function logDatabaseDiagnostic(error, operationType, path) {
  const errInfo = {
    error: error instanceof Error ? error.message : String(error),
    code: error && error.code ? error.code : undefined,
    operationType,
    path,
  };
  console.warn("Realtime DB Diagnostic:", JSON.stringify(errInfo));
  return errInfo;
}

/* --------------------------------------------------------------------------
   Application State
   -------------------------------------------------------------------------- */
const state = {
  records: [],
  nextSequence: 1001,
  editingId: null,
  pendingDeleteId: null,
  searchQuery: "",
  departmentFilter: "All",
  storageMode: "database", // "database" | "local"
  isLoading: true,
  isSaving: false,
  dbError: null,
  unsubscribeValue: null,
  connectionTimer: null,
};

/* --------------------------------------------------------------------------
   DOM References
   -------------------------------------------------------------------------- */
const dom = {
  toastContainer: document.getElementById("toastContainer"),
  sidebar: document.getElementById("sidebar"),
  sidebarBackdrop: document.getElementById("sidebarBackdrop"),
  mobileMenuBtn: document.getElementById("mobileMenuBtn"),
  closeSidebarBtn: document.getElementById("closeSidebarBtn"),
  sidebarAddBtn: document.getElementById("sidebarAddBtn"),
  headerAddBtn: document.getElementById("headerAddBtn"),
  navCountAll: document.getElementById("navCountAll"),
  sidebarStorageLabel: document.getElementById("sidebarStorageLabel"),
  sidebarStorageCount: document.getElementById("sidebarStorageCount"),
  deptNavButtons: document.querySelectorAll("[data-dept-filter]"),

  // Metrics
  metricTotal: document.getElementById("metricTotal"),
  metricDepartments: document.getElementById("metricDepartments"),
  metricFiltered: document.getElementById("metricFiltered"),
  metricLatestDate: document.getElementById("metricLatestDate"),

  // Form Elements
  formPanel: document.getElementById("formPanel"),
  formTitle: document.getElementById("formTitle"),
  formSubtitle: document.getElementById("formSubtitle"),
  recordForm: document.getElementById("recordForm"),
  recordIdInput: document.getElementById("recordId"),
  fullNameInput: document.getElementById("fullName"),
  emailInput: document.getElementById("email"),
  phoneInput: document.getElementById("phone"),
  departmentSelect: document.getElementById("department"),
  recordDateInput: document.getElementById("recordDate"),
  submitBtn: document.getElementById("submitBtn"),
  cancelResetBtn: document.getElementById("cancelResetBtn"),

  // Field Error Containers
  errors: {
    fullName: document.getElementById("fullNameError"),
    email: document.getElementById("emailError"),
    phone: document.getElementById("phoneError"),
    department: document.getElementById("departmentError"),
    recordDate: document.getElementById("recordDateError"),
  },

  // Table & Filter Controls
  tableMetaText: document.getElementById("tableMetaText"),
  searchInput: document.getElementById("searchInput"),
  clearSearchBtn: document.getElementById("clearSearchBtn"),
  departmentFilterSelect: document.getElementById("departmentFilterSelect"),
  tableWrapper: document.getElementById("tableWrapper"),
  recordsTableBody: document.getElementById("recordsTableBody"),

  // Empty State
  emptyState: document.getElementById("emptyState"),
  emptyStateTitle: document.getElementById("emptyStateTitle"),
  emptyStateDescription: document.getElementById("emptyStateDescription"),
  emptyAddBtn: document.getElementById("emptyAddBtn"),
  emptySampleBtn: document.getElementById("emptySampleBtn"),
  emptyClearBtn: document.getElementById("emptyClearBtn"),
  emptyRetryBtn: document.getElementById("emptyRetryBtn"),
  emptyLocalBtn: document.getElementById("emptyLocalBtn"),

  // Delete Modal
  deleteModal: document.getElementById("deleteModal"),
  deleteTargetName: document.getElementById("deleteTargetName"),
  deleteTargetId: document.getElementById("deleteTargetId"),
  cancelDeleteBtn: document.getElementById("cancelDeleteBtn"),
  confirmDeleteBtn: document.getElementById("confirmDeleteBtn"),
};

/* --------------------------------------------------------------------------
   Utility Helpers
   -------------------------------------------------------------------------- */
function getTodayISO() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function formatDisplayDate(isoDate) {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) {
    return isoDate || "—";
  }
  const [year, month, day] = isoDate.split("-");
  const months = [
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec",
  ];
  const monthName = months[Number(month) - 1] || month;
  return `${monthName} ${Number(day)}, ${year}`;
}

function extractSequenceNumber(idString) {
  const match = String(idString || "").match(/(\d+)$/);
  return match ? Number(match[1]) : 0;
}

function formatRecordId(sequenceNumber) {
  return `REC-${sequenceNumber}`;
}

function computeNextSequence(records, minSeq = 1001) {
  let highest = 1000;
  for (let i = 0; i < records.length; i += 1) {
    const seq = extractSequenceNumber(records[i].id);
    if (seq > highest) {
      highest = seq;
    }
  }
  return Math.max(minSeq, highest + 1);
}

function getFriendlyDatabaseMessage(error) {
  const code = error && error.code ? String(error.code).toLowerCase() : "";
  const message = error && error.message ? String(error.message) : "";
  const lowerMsg = message.toLowerCase();

  if (
    code.includes("permission_denied") ||
    code.includes("permission-denied") ||
    lowerMsg.includes("permission_denied") ||
    lowerMsg.includes("permission denied")
  ) {
    return "Realtime Database permission denied. Update your Firebase Realtime Database Rules in Firebase Console to allow read/write.";
  }
  if (
    lowerMsg.includes("network") ||
    lowerMsg.includes("offline") ||
    lowerMsg.includes("disconnected")
  ) {
    return "Firebase Realtime Database is unreachable. Check your internet connection and Firebase Console (crud-operations-61a3e), or switch to Local Storage.";
  }
  return message || "Unable to connect to Firebase Realtime Database.";
}

/* --------------------------------------------------------------------------
   LocalStorage Fallback Helpers
   -------------------------------------------------------------------------- */
function loadLocalRecords() {
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    const rawSeq = localStorage.getItem(LOCAL_SEQ_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    state.records = Array.isArray(parsed) ? parsed : [];
    state.nextSequence = computeNextSequence(
      state.records,
      rawSeq ? Number(rawSeq) : 1001
    );
  } catch (err) {
    state.records = [];
    state.nextSequence = 1001;
  }
}

function saveLocalRecords() {
  try {
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(state.records));
    localStorage.setItem(LOCAL_SEQ_KEY, String(state.nextSequence));
    return true;
  } catch (err) {
    showToast(
      "error",
      "Local Save Failed",
      "Browser LocalStorage is blocked or full."
    );
    return false;
  }
}

function switchToLocalMode() {
  if (state.unsubscribeValue) {
    state.unsubscribeValue();
    state.unsubscribeValue = null;
  }
  if (state.connectionTimer) {
    clearTimeout(state.connectionTimer);
    state.connectionTimer = null;
  }

  state.storageMode = "local";
  state.isLoading = false;
  state.dbError = null;
  loadLocalRecords();
  setCreateMode(false);
  renderAll();
  showToast(
    "info",
    "Local Storage Active",
    "Records are now saved locally in your browser."
  );
}

/* --------------------------------------------------------------------------
   Toast Notifications
   -------------------------------------------------------------------------- */
function createToastIcon(type) {
  const svgNS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(svgNS, "svg");
  svg.setAttribute("class", "toast-icon");
  svg.setAttribute("width", "18");
  svg.setAttribute("height", "18");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2.2");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");

  if (type === "success") {
    const path1 = document.createElementNS(svgNS, "path");
    path1.setAttribute("d", "M22 11.08V12a10 10 0 1 1-5.93-9.14");
    const poly = document.createElementNS(svgNS, "polyline");
    poly.setAttribute("points", "22 4 12 14.01 9 11.01");
    svg.appendChild(path1);
    svg.appendChild(poly);
  } else if (type === "error") {
    const circle = document.createElementNS(svgNS, "circle");
    circle.setAttribute("cx", "12");
    circle.setAttribute("cy", "12");
    circle.setAttribute("r", "10");
    const line1 = document.createElementNS(svgNS, "line");
    line1.setAttribute("x1", "12");
    line1.setAttribute("y1", "8");
    line1.setAttribute("x2", "12");
    line1.setAttribute("y2", "12");
    const line2 = document.createElementNS(svgNS, "line");
    line2.setAttribute("x1", "12");
    line2.setAttribute("y1", "16");
    line2.setAttribute("x2", "12.01");
    line2.setAttribute("y2", "16");
    svg.appendChild(circle);
    svg.appendChild(line1);
    svg.appendChild(line2);
  } else {
    const circle = document.createElementNS(svgNS, "circle");
    circle.setAttribute("cx", "12");
    circle.setAttribute("cy", "12");
    circle.setAttribute("r", "10");
    const line1 = document.createElementNS(svgNS, "line");
    line1.setAttribute("x1", "12");
    line1.setAttribute("y1", "16");
    line1.setAttribute("x2", "12");
    line1.setAttribute("y2", "12");
    const line2 = document.createElementNS(svgNS, "line");
    line2.setAttribute("x1", "12");
    line2.setAttribute("y1", "8");
    line2.setAttribute("x2", "12.01");
    line2.setAttribute("y2", "8");
    svg.appendChild(circle);
    svg.appendChild(line1);
    svg.appendChild(line2);
  }

  return svg;
}

function showToast(type, title, message) {
  const toast = document.createElement("div");
  toast.className = `toast toast--${type}`;
  toast.setAttribute("role", "status");

  const icon = createToastIcon(type);

  const body = document.createElement("div");
  body.className = "toast-body";

  const titleEl = document.createElement("p");
  titleEl.className = "toast-title";
  titleEl.textContent = title;

  const msgEl = document.createElement("p");
  msgEl.className = "toast-message";
  msgEl.textContent = message;

  body.appendChild(titleEl);
  body.appendChild(msgEl);

  const closeBtn = document.createElement("button");
  closeBtn.type = "button";
  closeBtn.className = "toast-close";
  closeBtn.setAttribute("aria-label", "Dismiss notification");
  closeBtn.textContent = "×";

  let dismissTimer = null;
  function dismiss() {
    if (dismissTimer) {
      clearTimeout(dismissTimer);
    }
    if (toast.parentNode) {
      toast.parentNode.removeChild(toast);
    }
  }

  closeBtn.addEventListener("click", dismiss);

  toast.appendChild(icon);
  toast.appendChild(body);
  toast.appendChild(closeBtn);
  dom.toastContainer.appendChild(toast);

  dismissTimer = setTimeout(dismiss, 4500);
}

/* --------------------------------------------------------------------------
   Form Validation
   -------------------------------------------------------------------------- */
function setFieldError(inputEl, errorEl, message) {
  if (message) {
    inputEl.classList.add("is-invalid");
    inputEl.setAttribute("aria-invalid", "true");
    errorEl.textContent = message;
  } else {
    inputEl.classList.remove("is-invalid");
    inputEl.removeAttribute("aria-invalid");
    errorEl.textContent = "";
  }
}

function clearAllFieldErrors() {
  setFieldError(dom.fullNameInput, dom.errors.fullName, "");
  setFieldError(dom.emailInput, dom.errors.email, "");
  setFieldError(dom.phoneInput, dom.errors.phone, "");
  setFieldError(dom.departmentSelect, dom.errors.department, "");
  setFieldError(dom.recordDateInput, dom.errors.recordDate, "");
}

function validateForm() {
  const fullName = dom.fullNameInput.value.trim();
  const email = dom.emailInput.value.trim();
  const phone = dom.phoneInput.value.trim();
  const department = dom.departmentSelect.value.trim();
  const recordDate = dom.recordDateInput.value.trim();

  let isValid = true;
  let firstInvalidInput = null;

  if (!fullName) {
    setFieldError(
      dom.fullNameInput,
      dom.errors.fullName,
      "Full name is required."
    );
    isValid = false;
    firstInvalidInput = firstInvalidInput || dom.fullNameInput;
  } else if (fullName.length < 2) {
    setFieldError(
      dom.fullNameInput,
      dom.errors.fullName,
      "Full name must be at least 2 characters."
    );
    isValid = false;
    firstInvalidInput = firstInvalidInput || dom.fullNameInput;
  } else if (!/[a-zA-Z]/.test(fullName)) {
    setFieldError(
      dom.fullNameInput,
      dom.errors.fullName,
      "Please enter a valid name containing letters."
    );
    isValid = false;
    firstInvalidInput = firstInvalidInput || dom.fullNameInput;
  } else {
    setFieldError(dom.fullNameInput, dom.errors.fullName, "");
  }

  const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  const normalizedEmail = email.toLowerCase();
  const duplicateEmail = state.records.some(
    (record) =>
      String(record.email || "").toLowerCase() === normalizedEmail &&
      record.id !== state.editingId
  );

  if (!email) {
    setFieldError(
      dom.emailInput,
      dom.errors.email,
      "Email address is required."
    );
    isValid = false;
    firstInvalidInput = firstInvalidInput || dom.emailInput;
  } else if (!emailPattern.test(email)) {
    setFieldError(
      dom.emailInput,
      dom.errors.email,
      "Enter a valid email address (e.g., name@company.com)."
    );
    isValid = false;
    firstInvalidInput = firstInvalidInput || dom.emailInput;
  } else if (duplicateEmail) {
    setFieldError(
      dom.emailInput,
      dom.errors.email,
      "A record with this email address already exists."
    );
    isValid = false;
    firstInvalidInput = firstInvalidInput || dom.emailInput;
  } else {
    setFieldError(dom.emailInput, dom.errors.email, "");
  }

  const digitCount = phone.replace(/\D/g, "").length;
  const phonePattern = /^[+\d\s().-]+$/;
  if (!phone) {
    setFieldError(
      dom.phoneInput,
      dom.errors.phone,
      "Phone number is required."
    );
    isValid = false;
    firstInvalidInput = firstInvalidInput || dom.phoneInput;
  } else if (!phonePattern.test(phone) || digitCount < 7 || digitCount > 15) {
    setFieldError(
      dom.phoneInput,
      dom.errors.phone,
      "Enter a valid phone number (7 to 15 digits)."
    );
    isValid = false;
    firstInvalidInput = firstInvalidInput || dom.phoneInput;
  } else {
    setFieldError(dom.phoneInput, dom.errors.phone, "");
  }

  if (!department) {
    setFieldError(
      dom.departmentSelect,
      dom.errors.department,
      "Please select a department."
    );
    isValid = false;
    firstInvalidInput = firstInvalidInput || dom.departmentSelect;
  } else {
    setFieldError(dom.departmentSelect, dom.errors.department, "");
  }

  if (!recordDate || !/^\d{4}-\d{2}-\d{2}$/.test(recordDate)) {
    setFieldError(
      dom.recordDateInput,
      dom.errors.recordDate,
      "Please select a valid date."
    );
    isValid = false;
    firstInvalidInput = firstInvalidInput || dom.recordDateInput;
  } else {
    setFieldError(dom.recordDateInput, dom.errors.recordDate, "");
  }

  if (!isValid && firstInvalidInput) {
    firstInvalidInput.focus();
  }

  return {
    isValid,
    values: {
      id: dom.recordIdInput.value.trim(),
      fullName,
      email,
      phone,
      department,
      date: recordDate,
    },
  };
}

/* --------------------------------------------------------------------------
   Form Mode Management (Create vs Edit)
   -------------------------------------------------------------------------- */
function setSavingState(isSaving) {
  state.isSaving = isSaving;
  dom.submitBtn.disabled = isSaving;
  dom.cancelResetBtn.disabled = isSaving;
  dom.confirmDeleteBtn.disabled = isSaving;
  dom.emptySampleBtn.disabled = isSaving;

  if (isSaving) {
    dom.submitBtn.textContent = state.editingId ? "Updating..." : "Saving...";
  } else {
    dom.submitBtn.textContent = state.editingId
      ? "Update Record"
      : "Add New Record";
  }
}

function setCreateMode(shouldFocus) {
  state.editingId = null;
  dom.formPanel.classList.remove("is-editing");
  dom.formTitle.textContent = "Add New Record";
  dom.formSubtitle.textContent =
    "Fill in all required details to save a new record.";
  dom.submitBtn.textContent = "Add New Record";
  dom.cancelResetBtn.textContent = "Reset";

  dom.recordForm.reset();
  dom.recordIdInput.value = formatRecordId(state.nextSequence);
  dom.recordDateInput.value = getTodayISO();
  clearAllFieldErrors();
  renderTable();

  if (shouldFocus) {
    dom.formPanel.scrollIntoView({ behavior: "smooth", block: "nearest" });
    dom.fullNameInput.focus();
  }
}

function startEditRecord(recordId) {
  const target = state.records.find((item) => item.id === recordId);
  if (!target) {
    showToast(
      "error",
      "Record Not Found",
      "Unable to locate the selected record."
    );
    return;
  }

  state.editingId = target.id;
  dom.formPanel.classList.add("is-editing");
  dom.formTitle.textContent = "Edit Record";
  dom.formSubtitle.textContent = `Updating record ${target.id}. Save changes or cancel.`;
  dom.submitBtn.textContent = "Update Record";
  dom.cancelResetBtn.textContent = "Cancel Edit";

  dom.recordIdInput.value = target.id;
  dom.fullNameInput.value = target.fullName;
  dom.emailInput.value = target.email;
  dom.phoneInput.value = target.phone;
  dom.departmentSelect.value = target.department;
  dom.recordDateInput.value = target.date;

  clearAllFieldErrors();
  renderTable();

  dom.formPanel.scrollIntoView({ behavior: "smooth", block: "nearest" });
  dom.fullNameInput.focus();
}

/* --------------------------------------------------------------------------
   Realtime Database Connection & Live Subscription
   -------------------------------------------------------------------------- */
function normalizeSnapshotRecords(rawObject) {
  if (!rawObject || typeof rawObject !== "object") {
    return [];
  }

  return Object.entries(rawObject)
    .filter(([, item]) => item && typeof item === "object")
    .map(([key, item]) => ({
      id: item.id || key,
      fullName: item.fullName || "",
      email: item.email || "",
      phone: item.phone || "",
      department: item.department || "",
      date: item.date || "",
      createdAt: Number(item.createdAt) || 0,
    }))
    .sort((a, b) => {
      if (b.createdAt !== a.createdAt) {
        return b.createdAt - a.createdAt;
      }
      return extractSequenceNumber(b.id) - extractSequenceNumber(a.id);
    });
}

async function connectToDatabase() {
  state.storageMode = "database";
  state.isLoading = true;
  state.dbError = null;
  renderAll();

  if (state.unsubscribeValue) {
    state.unsubscribeValue();
    state.unsubscribeValue = null;
  }
  if (state.connectionTimer) {
    clearTimeout(state.connectionTimer);
  }

  // Guard against infinite loading if socket connection stalls
  state.connectionTimer = setTimeout(() => {
    if (state.isLoading && state.storageMode === "database") {
      state.isLoading = false;
      state.dbError =
        "Realtime Database connection timed out. Verify your network and Firebase Rules for crud-operations-61a3e, or use Local Storage.";
      renderAll();
    }
  }, 7000);

  const recordsRef = ref(db, RECORDS_PATH);

  // Verify REST/server reachability immediately for quick error feedback
  try {
    await get(recordsRef);
  } catch (error) {
    logDatabaseDiagnostic(error, OperationType.GET, RECORDS_PATH);
    if (state.connectionTimer) {
      clearTimeout(state.connectionTimer);
      state.connectionTimer = null;
    }
    state.isLoading = false;
    state.dbError = getFriendlyDatabaseMessage(error);
    renderAll();
    return;
  }

  // Subscribe to live Realtime Database updates
  state.unsubscribeValue = onValue(
    recordsRef,
    (snapshot) => {
      if (state.connectionTimer) {
        clearTimeout(state.connectionTimer);
        state.connectionTimer = null;
      }

      state.isLoading = false;
      state.dbError = null;

      state.records = snapshot.exists()
        ? normalizeSnapshotRecords(snapshot.val())
        : [];

      state.nextSequence = computeNextSequence(state.records);
      if (!state.editingId) {
        dom.recordIdInput.value = formatRecordId(state.nextSequence);
      }

      renderAll();
    },
    (error) => {
      if (state.connectionTimer) {
        clearTimeout(state.connectionTimer);
        state.connectionTimer = null;
      }

      state.isLoading = false;
      const friendly = getFriendlyDatabaseMessage(error);
      state.dbError = friendly;
      logDatabaseDiagnostic(error, OperationType.LIST, RECORDS_PATH);
      renderAll();
      showToast("error", "Database Error", friendly);
    }
  );
}

/* --------------------------------------------------------------------------
   CRUD Operations (Realtime Database + LocalStorage Fallback)
   -------------------------------------------------------------------------- */
async function awaitDatabaseWrite(writePromise, operationType, path) {
  let timedOut = false;

  const guardedPromise = writePromise.then(
    () => "synced",
    (error) => {
      if (timedOut) {
        logDatabaseDiagnostic(error, operationType, path);
        showToast("error", "Sync Failed", getFriendlyDatabaseMessage(error));
      }
      throw error;
    }
  );

  let timerId = null;
  const timeoutPromise = new Promise((resolve) => {
    timerId = setTimeout(() => {
      timedOut = true;
      resolve("queued");
    }, 3500);
  });

  try {
    return await Promise.race([guardedPromise, timeoutPromise]);
  } finally {
    if (timerId) {
      clearTimeout(timerId);
    }
  }
}

async function createRecord(formData) {
  const newId = formatRecordId(state.nextSequence);

  if (state.storageMode === "local") {
    const nowISO = new Date().toISOString();
    const newRecord = {
      id: newId,
      fullName: formData.fullName,
      email: formData.email,
      phone: formData.phone,
      department: formData.department,
      date: formData.date,
      createdAt: Date.now(),
      updatedAt: nowISO,
    };
    state.records.unshift(newRecord);
    state.nextSequence += 1;
    if (saveLocalRecords()) {
      setCreateMode(false);
      renderAll();
      showToast(
        "success",
        "Record Saved",
        `${newRecord.fullName} (${newId}) was saved locally.`
      );
    }
    return;
  }

  const recordRef = ref(db, `${RECORDS_PATH}/${newId}`);
  setSavingState(true);
  try {
    const writeStatus = await awaitDatabaseWrite(
      set(recordRef, {
        id: newId,
        fullName: formData.fullName,
        email: formData.email,
        phone: formData.phone,
        department: formData.department,
        date: formData.date,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }),
      OperationType.CREATE,
      `${RECORDS_PATH}/${newId}`
    );

    setCreateMode(false);
    showToast(
      "success",
      "Record Saved",
      writeStatus === "queued"
        ? `${formData.fullName} (${newId}) saved and syncing with Realtime Database.`
        : `${formData.fullName} (${newId}) was saved to Realtime Database.`
    );
  } catch (error) {
    logDatabaseDiagnostic(
      error,
      OperationType.CREATE,
      `${RECORDS_PATH}/${newId}`
    );
    showToast("error", "Create Failed", getFriendlyDatabaseMessage(error));
  } finally {
    setSavingState(false);
  }
}

async function updateRecord(formData) {
  const targetId = state.editingId;
  if (!targetId) {
    return;
  }

  if (state.storageMode === "local") {
    const index = state.records.findIndex((item) => item.id === targetId);
    if (index === -1) {
      showToast("error", "Update Failed", "Record not found.");
      setCreateMode(false);
      return;
    }
    state.records[index] = {
      ...state.records[index],
      fullName: formData.fullName,
      email: formData.email,
      phone: formData.phone,
      department: formData.department,
      date: formData.date,
      updatedAt: new Date().toISOString(),
    };
    if (saveLocalRecords()) {
      setCreateMode(false);
      renderAll();
      showToast(
        "success",
        "Record Updated",
        `Changes to ${formData.fullName} (${targetId}) were saved.`
      );
    }
    return;
  }

  const recordRef = ref(db, `${RECORDS_PATH}/${targetId}`);
  setSavingState(true);
  try {
    const writeStatus = await awaitDatabaseWrite(
      update(recordRef, {
        fullName: formData.fullName,
        email: formData.email,
        phone: formData.phone,
        department: formData.department,
        date: formData.date,
        updatedAt: serverTimestamp(),
      }),
      OperationType.UPDATE,
      `${RECORDS_PATH}/${targetId}`
    );

    setCreateMode(false);
    showToast(
      "success",
      "Record Updated",
      writeStatus === "queued"
        ? `Changes to ${formData.fullName} (${targetId}) saved and syncing.`
        : `Changes to ${formData.fullName} (${targetId}) were saved.`
    );
  } catch (error) {
    logDatabaseDiagnostic(
      error,
      OperationType.UPDATE,
      `${RECORDS_PATH}/${targetId}`
    );
    showToast("error", "Update Failed", getFriendlyDatabaseMessage(error));
  } finally {
    setSavingState(false);
  }
}

async function deleteRecord(recordId) {
  const target = state.records.find((item) => item.id === recordId);

  if (state.storageMode === "local") {
    state.records = state.records.filter((item) => item.id !== recordId);
    if (saveLocalRecords()) {
      if (state.editingId === recordId) {
        setCreateMode(false);
      }
      closeDeleteModal();
      renderAll();
      showToast(
        "success",
        "Record Deleted",
        `${target ? target.fullName : recordId} (${recordId}) was removed.`
      );
    }
    return;
  }

  const recordRef = ref(db, `${RECORDS_PATH}/${recordId}`);
  setSavingState(true);
  try {
    await awaitDatabaseWrite(
      remove(recordRef),
      OperationType.DELETE,
      `${RECORDS_PATH}/${recordId}`
    );

    if (state.editingId === recordId) {
      setCreateMode(false);
    }
    closeDeleteModal();
    showToast(
      "success",
      "Record Deleted",
      `${target ? target.fullName : recordId} (${recordId}) was removed.`
    );
  } catch (error) {
    logDatabaseDiagnostic(
      error,
      OperationType.DELETE,
      `${RECORDS_PATH}/${recordId}`
    );
    showToast("error", "Delete Failed", getFriendlyDatabaseMessage(error));
  } finally {
    setSavingState(false);
  }
}

async function loadSampleRecords() {
  const today = getTodayISO();
  const samples = [
    {
      fullName: "Priya Nair",
      email: "priya.nair@meridian.org",
      phone: "+1 415 555 0148",
      department: "Engineering",
      date: today,
    },
    {
      fullName: "Marcus Vance",
      email: "marcus.vance@meridian.org",
      phone: "+1 212 555 0183",
      department: "Product",
      date: "2026-12-08",
    },
    {
      fullName: "Elena Rostova",
      email: "elena.rostova@meridian.org",
      phone: "+1 312 555 0119",
      department: "Design",
      date: "2026-12-04",
    },
    {
      fullName: "David Okafor",
      email: "david.okafor@meridian.org",
      phone: "+1 650 555 0175",
      department: "Operations",
      date: "2026-11-29",
    },
    {
      fullName: "Hannah Lindqvist",
      email: "hannah.lindqvist@meridian.org",
      phone: "+1 206 555 0164",
      department: "Finance",
      date: "2026-11-21",
    },
  ];

  if (state.storageMode === "local") {
    const nowMs = Date.now();
    const created = samples.map((item, idx) => {
      const id = formatRecordId(state.nextSequence);
      state.nextSequence += 1;
      return {
        id,
        fullName: item.fullName,
        email: item.email,
        phone: item.phone,
        department: item.department,
        date: item.date,
        createdAt: nowMs - idx,
        updatedAt: new Date().toISOString(),
      };
    });
    state.records = created.concat(state.records);
    if (saveLocalRecords()) {
      dom.recordIdInput.value = formatRecordId(state.nextSequence);
      renderAll();
      showToast(
        "info",
        "Sample Records Added",
        `${created.length} sample directory records saved locally.`
      );
    }
    return;
  }

  setSavingState(true);
  try {
    const updates = {};
    let seq = computeNextSequence(state.records);
    const baseTime = Date.now();

    samples.forEach((item, idx) => {
      const id = formatRecordId(seq);
      seq += 1;
      updates[id] = {
        id,
        fullName: item.fullName,
        email: item.email,
        phone: item.phone,
        department: item.department,
        date: item.date,
        createdAt: baseTime + (samples.length - idx),
        updatedAt: serverTimestamp(),
      };
    });

    await awaitDatabaseWrite(
      update(ref(db, RECORDS_PATH), updates),
      OperationType.WRITE,
      RECORDS_PATH
    );
    showToast(
      "info",
      "Sample Records Added",
      `${samples.length} sample directory records added.`
    );
  } catch (error) {
    logDatabaseDiagnostic(error, OperationType.WRITE, RECORDS_PATH);
    showToast(
      "error",
      "Sample Load Failed",
      getFriendlyDatabaseMessage(error)
    );
  } finally {
    setSavingState(false);
  }
}

/* --------------------------------------------------------------------------
   Filtering & Rendering
   -------------------------------------------------------------------------- */
function getFilteredRecords() {
  const queryText = state.searchQuery.trim().toLowerCase();
  const dept = state.departmentFilter;

  return state.records.filter((record) => {
    const matchesDept = dept === "All" || record.department === dept;
    if (!matchesDept) {
      return false;
    }

    if (!queryText) {
      return true;
    }

    const nameMatch = String(record.fullName || "")
      .toLowerCase()
      .includes(queryText);
    const emailMatch = String(record.email || "")
      .toLowerCase()
      .includes(queryText);
    return nameMatch || emailMatch;
  });
}

function renderMetrics(filteredRecords) {
  const total = state.records.length;
  const uniqueDepts = new Set(
    state.records.map((r) => r.department).filter(Boolean)
  ).size;

  let latestDate = "—";
  if (total > 0) {
    const sortedDates = state.records
      .map((r) => r.date)
      .filter(Boolean)
      .sort()
      .reverse();
    if (sortedDates.length > 0) {
      latestDate = formatDisplayDate(sortedDates[0]);
    }
  }

  dom.metricTotal.textContent = String(total);
  dom.metricDepartments.textContent = String(uniqueDepts);
  dom.metricFiltered.textContent = String(filteredRecords.length);
  dom.metricLatestDate.textContent = latestDate;

  dom.navCountAll.textContent = String(total);

  dom.sidebarStorageCount.classList.remove("is-error");
  if (state.storageMode === "local") {
    dom.sidebarStorageLabel.textContent = "Local Storage";
    dom.sidebarStorageCount.textContent =
      total === 1 ? "1 saved" : `${total} saved`;
  } else {
    dom.sidebarStorageLabel.textContent = "Realtime DB";
    if (state.isLoading) {
      dom.sidebarStorageCount.textContent = "Syncing...";
    } else if (state.dbError) {
      dom.sidebarStorageCount.textContent = "Offline";
      dom.sidebarStorageCount.classList.add("is-error");
    } else {
      dom.sidebarStorageCount.textContent =
        total === 1 ? "1 synced" : `${total} synced`;
    }
  }

  if (state.isLoading) {
    dom.tableMetaText.textContent =
      "Loading records from Realtime Database...";
  } else if (total === 0) {
    dom.tableMetaText.textContent = "0 total records";
  } else if (filteredRecords.length === total) {
    dom.tableMetaText.textContent =
      total === 1 ? "1 total record" : `${total} total records`;
  } else {
    dom.tableMetaText.textContent = `Showing ${filteredRecords.length} of ${total} records`;
  }
}

function syncSidebarDepartmentUI() {
  dom.deptNavButtons.forEach((btn) => {
    const filterValue = btn.getAttribute("data-dept-filter");
    if (filterValue === state.departmentFilter) {
      btn.classList.add("is-active");
    } else {
      btn.classList.remove("is-active");
    }
  });
  dom.departmentFilterSelect.value = state.departmentFilter;
}

function renderTable() {
  const filtered = getFilteredRecords();
  renderMetrics(filtered);

  dom.recordsTableBody.textContent = "";

  if (state.isLoading) {
    dom.tableWrapper.hidden = true;
    dom.emptyState.hidden = false;
    dom.emptyStateTitle.textContent = "Connecting to Realtime Database...";
    dom.emptyStateDescription.textContent =
      "Checking connection to Firebase project crud-operations-61a3e.";
    dom.emptyAddBtn.hidden = true;
    dom.emptySampleBtn.hidden = true;
    dom.emptyClearBtn.hidden = true;
    dom.emptyRetryBtn.hidden = true;
    dom.emptyLocalBtn.hidden = true;
    return;
  }

  if (
    state.storageMode === "database" &&
    state.dbError &&
    state.records.length === 0
  ) {
    dom.tableWrapper.hidden = true;
    dom.emptyState.hidden = false;
    dom.emptyStateTitle.textContent = "Database Connection Unavailable";
    dom.emptyStateDescription.textContent = state.dbError;
    dom.emptyAddBtn.hidden = true;
    dom.emptySampleBtn.hidden = true;
    dom.emptyClearBtn.hidden = true;
    dom.emptyRetryBtn.hidden = false;
    dom.emptyLocalBtn.hidden = false;
    return;
  }

  if (filtered.length === 0) {
    dom.tableWrapper.hidden = true;
    dom.emptyState.hidden = false;
    dom.emptyRetryBtn.hidden = true;
    dom.emptyLocalBtn.hidden = true;

    const hasAnyRecords = state.records.length > 0;
    if (hasAnyRecords) {
      dom.emptyStateTitle.textContent = "No matching records found";
      dom.emptyStateDescription.textContent =
        "Try adjusting your name or email search query, or reset the department filter.";
      dom.emptyAddBtn.hidden = true;
      dom.emptySampleBtn.hidden = true;
      dom.emptyClearBtn.hidden = false;
    } else {
      dom.emptyStateTitle.textContent = "No records saved yet";
      dom.emptyStateDescription.textContent =
        state.storageMode === "local"
          ? "Add your first record using the form, or load sample directory entries stored in your browser."
          : "Add your first record using the form, or load sample directory entries to save directly to Firebase Realtime Database.";
      dom.emptyAddBtn.hidden = false;
      dom.emptySampleBtn.hidden = false;
      dom.emptyClearBtn.hidden = true;
    }
    return;
  }

  dom.emptyState.hidden = true;
  dom.tableWrapper.hidden = false;

  const fragment = document.createDocumentFragment();

  filtered.forEach((record) => {
    const tr = document.createElement("tr");
    if (record.id === state.editingId) {
      tr.classList.add("is-editing-row");
    }

    const idCell = document.createElement("td");
    idCell.className = "cell-id";
    idCell.setAttribute("data-label", "ID");
    idCell.textContent = record.id;

    const nameCell = document.createElement("td");
    nameCell.className = "cell-name";
    nameCell.setAttribute("data-label", "Full Name");
    nameCell.title = record.fullName;
    nameCell.textContent = record.fullName;

    const emailCell = document.createElement("td");
    emailCell.className = "cell-email";
    emailCell.setAttribute("data-label", "Email Address");
    emailCell.title = record.email;
    emailCell.textContent = record.email;

    const phoneCell = document.createElement("td");
    phoneCell.className = "cell-phone";
    phoneCell.setAttribute("data-label", "Phone Number");
    phoneCell.textContent = record.phone;

    const deptCell = document.createElement("td");
    deptCell.className = "cell-department";
    deptCell.setAttribute("data-label", "Department");
    deptCell.textContent = record.department;

    const dateCell = document.createElement("td");
    dateCell.className = "cell-date";
    dateCell.setAttribute("data-label", "Date");
    dateCell.textContent = formatDisplayDate(record.date);

    const actionsCell = document.createElement("td");
    actionsCell.className = "cell-actions";
    actionsCell.setAttribute("data-label", "Actions");

    const actionGroup = document.createElement("div");
    actionGroup.className = "row-actions";

    const editBtn = document.createElement("button");
    editBtn.type = "button";
    editBtn.className = "btn btn-sm btn-edit";
    editBtn.textContent = "Edit";
    editBtn.setAttribute("aria-label", `Edit ${record.fullName}`);
    editBtn.addEventListener("click", () => startEditRecord(record.id));

    const deleteBtn = document.createElement("button");
    deleteBtn.type = "button";
    deleteBtn.className = "btn btn-sm btn-delete";
    deleteBtn.textContent = "Delete";
    deleteBtn.setAttribute("aria-label", `Delete ${record.fullName}`);
    deleteBtn.addEventListener("click", () => openDeleteModal(record));

    actionGroup.appendChild(editBtn);
    actionGroup.appendChild(deleteBtn);
    actionsCell.appendChild(actionGroup);

    tr.appendChild(idCell);
    tr.appendChild(nameCell);
    tr.appendChild(emailCell);
    tr.appendChild(phoneCell);
    tr.appendChild(deptCell);
    tr.appendChild(dateCell);
    tr.appendChild(actionsCell);

    fragment.appendChild(tr);
  });

  dom.recordsTableBody.appendChild(fragment);
}

function renderAll() {
  syncSidebarDepartmentUI();
  renderTable();
}

/* --------------------------------------------------------------------------
   Delete Confirmation Modal
   -------------------------------------------------------------------------- */
function openDeleteModal(record) {
  state.pendingDeleteId = record.id;
  dom.deleteTargetName.textContent = record.fullName;
  dom.deleteTargetId.textContent = record.id;
  dom.deleteModal.hidden = false;
  dom.cancelDeleteBtn.focus();
}

function closeDeleteModal() {
  state.pendingDeleteId = null;
  dom.deleteModal.hidden = true;
}

/* --------------------------------------------------------------------------
   Mobile Navigation Drawer
   -------------------------------------------------------------------------- */
function openSidebarDrawer() {
  dom.sidebar.classList.add("is-open");
  dom.sidebarBackdrop.hidden = false;
  dom.mobileMenuBtn.setAttribute("aria-expanded", "true");
}

function closeSidebarDrawer() {
  dom.sidebar.classList.remove("is-open");
  dom.sidebarBackdrop.hidden = true;
  dom.mobileMenuBtn.setAttribute("aria-expanded", "false");
}

/* --------------------------------------------------------------------------
   Event Listeners
   -------------------------------------------------------------------------- */
function bindEvents() {
  dom.recordForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (state.isSaving) {
      return;
    }

    const validation = validateForm();
    if (!validation.isValid) {
      showToast(
        "error",
        "Validation Error",
        "Please fix the highlighted form fields before saving."
      );
      return;
    }

    if (state.editingId) {
      await updateRecord(validation.values);
    } else {
      await createRecord(validation.values);
    }
  });

  dom.cancelResetBtn.addEventListener("click", () => {
    const wasEditing = Boolean(state.editingId);
    setCreateMode(false);
    if (wasEditing) {
      showToast("info", "Edit Cancelled", "Form returned to create mode.");
    }
  });

  dom.fullNameInput.addEventListener("input", () => {
    setFieldError(dom.fullNameInput, dom.errors.fullName, "");
  });
  dom.emailInput.addEventListener("input", () => {
    setFieldError(dom.emailInput, dom.errors.email, "");
  });
  dom.phoneInput.addEventListener("input", () => {
    setFieldError(dom.phoneInput, dom.errors.phone, "");
  });
  dom.departmentSelect.addEventListener("change", () => {
    setFieldError(dom.departmentSelect, dom.errors.department, "");
  });
  dom.recordDateInput.addEventListener("change", () => {
    setFieldError(dom.recordDateInput, dom.errors.recordDate, "");
  });

  dom.searchInput.addEventListener("input", (event) => {
    state.searchQuery = event.target.value;
    dom.clearSearchBtn.hidden = state.searchQuery.length === 0;
    renderTable();
  });

  dom.clearSearchBtn.addEventListener("click", () => {
    state.searchQuery = "";
    dom.searchInput.value = "";
    dom.clearSearchBtn.hidden = true;
    renderTable();
    dom.searchInput.focus();
  });

  dom.departmentFilterSelect.addEventListener("change", (event) => {
    state.departmentFilter = event.target.value;
    renderAll();
  });

  dom.deptNavButtons.forEach((button) => {
    button.addEventListener("click", () => {
      state.departmentFilter = button.getAttribute("data-dept-filter") || "All";
      renderAll();
      closeSidebarDrawer();
    });
  });

  dom.headerAddBtn.addEventListener("click", () => {
    setCreateMode(true);
  });

  dom.sidebarAddBtn.addEventListener("click", () => {
    closeSidebarDrawer();
    setCreateMode(true);
  });

  dom.emptyAddBtn.addEventListener("click", () => {
    setCreateMode(true);
  });

  dom.emptySampleBtn.addEventListener("click", () => {
    loadSampleRecords();
  });

  dom.emptyClearBtn.addEventListener("click", () => {
    state.searchQuery = "";
    state.departmentFilter = "All";
    dom.searchInput.value = "";
    dom.clearSearchBtn.hidden = true;
    renderAll();
  });

  dom.emptyRetryBtn.addEventListener("click", () => {
    connectToDatabase();
  });

  dom.emptyLocalBtn.addEventListener("click", () => {
    switchToLocalMode();
  });

  dom.cancelDeleteBtn.addEventListener("click", closeDeleteModal);
  dom.confirmDeleteBtn.addEventListener("click", () => {
    if (state.pendingDeleteId && !state.isSaving) {
      deleteRecord(state.pendingDeleteId);
    }
  });

  dom.deleteModal.addEventListener("click", (event) => {
    if (event.target === dom.deleteModal && !state.isSaving) {
      closeDeleteModal();
    }
  });

  dom.mobileMenuBtn.addEventListener("click", openSidebarDrawer);
  dom.closeSidebarBtn.addEventListener("click", closeSidebarDrawer);
  dom.sidebarBackdrop.addEventListener("click", closeSidebarDrawer);

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      if (!dom.deleteModal.hidden && !state.isSaving) {
        closeDeleteModal();
      } else if (dom.sidebar.classList.contains("is-open")) {
        closeSidebarDrawer();
      }
    }
  });
}

/* --------------------------------------------------------------------------
   Initialization
   -------------------------------------------------------------------------- */
function init() {
  bindEvents();
  setCreateMode(false);
  connectToDatabase();
}

init();
