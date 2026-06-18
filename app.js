const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));
const uid = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const fmtTime = date => date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
const fmtDate = date => date.toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" });

class Store {
  constructor(namespace) {
    this.namespace = namespace;
    this.db = null;
  }

  get(key, fallback) {
    try {
      const raw = localStorage.getItem(`${this.namespace}:${key}`);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  set(key, value) {
    localStorage.setItem(`${this.namespace}:${key}`, JSON.stringify(value));
    return value;
  }

  async openDB() {
    if (this.db) return this.db;
    this.db = await new Promise((resolve, reject) => {
      const request = indexedDB.open("iphone-simulator", 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains("photos")) db.createObjectStore("photos", { keyPath: "id" });
        if (!db.objectStoreNames.contains("files")) db.createObjectStore("files", { keyPath: "id" });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    return this.db;
  }

  async all(storeName) {
    const db = await this.openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, "readonly");
      const request = tx.objectStore(storeName).getAll();
      request.onsuccess = () => resolve(request.result || []);
      request.onerror = () => reject(request.error);
    });
  }

  async put(storeName, value) {
    const db = await this.openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, "readwrite");
      const request = tx.objectStore(storeName).put(value);
      request.onsuccess = () => resolve(value);
      request.onerror = () => reject(request.error);
    });
  }

  async delete(storeName, id) {
    const db = await this.openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, "readwrite");
      const request = tx.objectStore(storeName).delete(id);
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });
  }
}

class PhoneOS {
  constructor() {
    this.store = new Store("iossim");
    this.state = {
      unlocked: false,
      currentPage: 0,
      battery: this.store.get("battery", 100),
      toggles: this.store.get("toggles", { wifi: true, bluetooth: true, airplane: false, flashlight: false }),
      settings: this.store.get("settings", {
        theme: "dark",
        wallpaper: "aurora",
        accent: "#4da3ff",
        fontScale: 1,
        brightness: 100,
        volume: 65
      }),
      notifications: this.store.get("notifications", [
        { id: uid(), title: "Welcome", body: "Your iPhone simulator is ready.", time: Date.now() },
        { id: uid(), title: "Tip", body: "Swipe from the upper right for Control Center.", time: Date.now() }
      ]),
      apps: [],
      folders: this.store.get("folders", []),
      activeApp: null,
      cameraStream: null,
      cameraFacing: "user",
      calc: { expression: "", result: "0" },
      stopwatch: { running: false, startedAt: 0, elapsed: 0, timer: null },
      timer: { remaining: 0, timer: null },
      audio: new Audio()
    };
    this.drag = { item: null, start: 0, timer: null };
    this.boot();
  }

  async boot() {
    this.cacheDom();
    this.defineApps();
    this.applySettings();
    this.renderHome();
    this.renderNotifications();
    this.bindSystemEvents();
    this.tickClock();
    setInterval(() => this.tickClock(), 1000);
    setInterval(() => this.drainBattery(), 45000);
    await this.store.openDB().catch(() => this.toast("IndexedDB unavailable; using LocalStorage only."));
    setTimeout(() => $("#boot").classList.add("hidden"), 1200);
    this.toast("Simulator loaded");
    this.registerServiceWorker();
  }

  cacheDom() {
    this.el = {
      phone: $("#phone"),
      lock: $("#lockScreen"),
      home: $("#homeScreen"),
      pages: $("#pages"),
      dots: $("#pageDots"),
      dock: $("#dock"),
      appLayer: $("#appLayer"),
      island: $("#dynamicIsland"),
      toast: $("#toastHost"),
      control: $("#controlCenter"),
      shade: $("#notificationShade"),
      shadeList: $("#shadeList"),
      notificationPanel: $("#notificationPanel"),
      contextMenu: $("#contextMenu"),
      spotlight: $("#spotlight"),
      spotlightInput: $("#spotlightInput"),
      spotlightResults: $("#spotlightResults"),
      flash: $("#cameraFlash"),
      wallpaperLayer: $("#wallpaperLayer")
    };
  }

  defineApps() {
    const gradient = {
      camera: "linear-gradient(145deg,#dce3ed,#596070)",
      gallery: "linear-gradient(145deg,#ff5f7e,#ffd05f,#50d98c,#4da3ff)",
      calculator: "linear-gradient(145deg,#31333b,#0a0b0f)",
      notes: "linear-gradient(145deg,#fff08d,#ffb22f)",
      calendar: "linear-gradient(145deg,#fff,#e5eaf2)",
      weather: "linear-gradient(145deg,#77d6ff,#4168ff)",
      music: "linear-gradient(145deg,#ff4f8b,#6b5bff)",
      browser: "linear-gradient(145deg,#6ddcff,#246bff)",
      settings: "linear-gradient(145deg,#cfd7e5,#667186)",
      messages: "linear-gradient(145deg,#62e786,#0baa52)",
      phone: "linear-gradient(145deg,#54e279,#088941)",
      contacts: "linear-gradient(145deg,#ffbf65,#ff7e49)",
      clock: "linear-gradient(145deg,#232735,#05070b)",
      files: "linear-gradient(145deg,#73beff,#256dff)"
    };
    this.state.apps = [
      { id: "camera", name: "Camera", icon: "camera", color: gradient.camera, render: () => this.cameraApp() },
      { id: "gallery", name: "Gallery", icon: "images", color: gradient.gallery, render: () => this.galleryApp() },
      { id: "calculator", name: "Calculator", icon: "calculator", color: gradient.calculator, render: () => this.calculatorApp() },
      { id: "notes", name: "Notes", icon: "notebook-pen", color: gradient.notes, render: () => this.notesApp() },
      { id: "calendar", name: "Calendar", icon: "calendar-days", color: gradient.calendar, render: () => this.calendarApp() },
      { id: "weather", name: "Weather", icon: "cloud-sun", color: gradient.weather, render: () => this.weatherApp() },
      { id: "music", name: "Music", icon: "music", color: gradient.music, render: () => this.musicApp() },
      { id: "browser", name: "Browser", icon: "globe", color: gradient.browser, render: () => this.browserApp() },
      { id: "settings", name: "Settings", icon: "settings", color: gradient.settings, render: () => this.settingsApp() },
      { id: "messages", name: "Messages", icon: "message-circle", color: gradient.messages, render: () => this.messagesApp() },
      { id: "phone", name: "Phone", icon: "phone", color: gradient.phone, render: () => this.phoneApp() },
      { id: "contacts", name: "Contacts", icon: "contact", color: gradient.contacts, render: () => this.contactsApp() },
      { id: "clock", name: "Clock", icon: "clock-3", color: gradient.clock, render: () => this.clockApp() },
      { id: "files", name: "Files", icon: "folder-open", color: gradient.files, render: () => this.filesApp() }
    ];
    this.dockIds = ["phone", "messages", "browser", "music"];
  }

  bindSystemEvents() {
    $("#unlockHandle").addEventListener("pointerup", () => this.unlock());
    $("#lockGlyph").addEventListener("click", () => this.unlock());
    this.el.island.addEventListener("click", () => this.toggleNotifications());
    $("#clearNotifications").addEventListener("click", () => {
      this.state.notifications = [];
      this.persist("notifications", []);
      this.renderNotifications();
    });
    $("#searchButton").addEventListener("click", () => this.openSpotlight());
    this.el.spotlight.addEventListener("click", event => {
      if (event.target === this.el.spotlight) this.closeSpotlight();
    });
    this.el.spotlightInput.addEventListener("input", () => this.renderSpotlight());

    $("#brightness").addEventListener("input", event => {
      this.state.settings.brightness = Number(event.target.value);
      this.applySettings();
      this.persist("settings", this.state.settings);
    });
    $("#volume").addEventListener("input", event => {
      this.state.settings.volume = Number(event.target.value);
      this.state.audio.volume = event.target.value / 100;
      this.persist("settings", this.state.settings);
    });
    $("#themeQuickToggle").addEventListener("click", () => {
      this.state.settings.theme = this.state.settings.theme === "dark" ? "light" : "dark";
      this.applySettings();
      this.persist("settings", this.state.settings);
      this.toast(`${this.state.settings.theme} mode`);
    });
    $$(".cc-toggle").forEach(button => button.addEventListener("click", () => this.toggleControl(button.dataset.toggle)));
    $$("[data-open-app]").forEach(button => button.addEventListener("click", () => this.openApp(button.dataset.openApp)));
    document.addEventListener("pointerdown", event => this.handleEdgeStart(event));
    document.addEventListener("keydown", event => this.handleShortcuts(event));
    document.addEventListener("click", event => {
      if (!this.el.contextMenu.contains(event.target)) this.el.contextMenu.classList.remove("open");
    });
    this.el.pages.addEventListener("scroll", () => {
      const page = Math.round(this.el.pages.scrollLeft / this.el.pages.clientWidth);
      if (page !== this.state.currentPage) {
        this.state.currentPage = page;
        this.renderDots();
      }
    });
  }

  handleEdgeStart(event) {
    const rect = this.el.phone.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    if (y < 52 && x > rect.width * .58) {
      this.el.control.classList.toggle("open");
      this.el.shade.classList.remove("open");
    } else if (y < 52 && x < rect.width * .42) {
      this.toggleNotifications();
    }
  }

  handleShortcuts(event) {
    if (event.key === "Escape") {
      this.closeSpotlight();
      this.closeApp();
      this.el.control.classList.remove("open");
      this.el.shade.classList.remove("open");
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
      event.preventDefault();
      this.openSpotlight();
    }
    if (event.key === "Home") this.closeApp();
    if (event.key.toLowerCase() === "l" && !event.ctrlKey) this.lock();
  }

  unlock() {
    if (this.state.unlocked) return;
    const glyph = $("#lockGlyph");
    glyph.classList.add("faceid");
    glyph.innerHTML = `<i data-lucide="scan-face"></i>`;
    this.createIcons();
    this.haptic();
    setTimeout(() => {
      this.state.unlocked = true;
      this.el.lock.classList.remove("active");
      this.el.home.classList.add("active");
      this.toast("Unlocked with Face ID");
    }, 720);
  }

  lock() {
    this.closeApp();
    this.state.unlocked = false;
    this.el.home.classList.remove("active");
    this.el.lock.classList.add("active");
    $("#lockGlyph").classList.remove("faceid");
    $("#lockGlyph").innerHTML = `<i data-lucide="lock"></i>`;
    this.createIcons();
  }

  tickClock() {
    const now = new Date();
    $("#statusTime").textContent = fmtTime(now);
    $("#lockTime").textContent = fmtTime(now);
    $("#lockDate").textContent = fmtDate(now);
  }

  drainBattery() {
    this.state.battery = clamp(this.state.battery - (this.state.toggles.flashlight ? 2 : 1), 5, 100);
    this.persist("battery", this.state.battery);
    this.updateStatus();
  }

  updateStatus() {
    $("#batteryText").textContent = `${this.state.battery}%`;
    $("#ccBattery").textContent = `${this.state.battery}%`;
    $("#batteryStatus").style.setProperty("--battery", `${this.state.battery}%`);
    $("#wifiIcon").style.opacity = this.state.toggles.wifi && !this.state.toggles.airplane ? "1" : ".28";
    $("#signalBars").style.opacity = this.state.toggles.airplane ? ".28" : "1";
    $$(".cc-toggle").forEach(button => button.classList.toggle("active", !!this.state.toggles[button.dataset.toggle]));
  }

  applySettings() {
    const s = this.state.settings;
    this.el.phone.classList.toggle("theme-dark", s.theme === "dark");
    this.el.phone.classList.toggle("theme-light", s.theme === "light");
    ["aurora", "silver", "sunset", "graphite"].forEach(name => this.el.phone.classList.toggle(`wallpaper-${name}`, s.wallpaper === name));
    this.el.phone.style.setProperty("--accent", s.accent);
    this.el.phone.style.setProperty("--font-scale", s.fontScale);
    this.el.wallpaperLayer.style.setProperty("--brightness", s.brightness / 100);
    $("#brightness").value = s.brightness;
    $("#volume").value = s.volume;
    this.state.audio.volume = s.volume / 100;
    this.updateStatus();
  }

  persist(key, value) {
    this.store.set(key, value);
  }

  renderHome() {
    const savedOrder = this.store.get("appOrder", this.state.apps.map(app => app.id));
    const appsById = Object.fromEntries(this.state.apps.map(app => [app.id, app]));
    const ordered = savedOrder.map(id => appsById[id]).filter(Boolean);
    this.state.apps.filter(app => !savedOrder.includes(app.id)).forEach(app => ordered.push(app));
    const homeApps = ordered.filter(app => !this.dockIds.includes(app.id));
    const pages = [];
    for (let i = 0; i < homeApps.length; i += 12) pages.push(homeApps.slice(i, i + 12));
    this.el.pages.innerHTML = pages.map((page, pageIndex) => `
      <div class="app-page" data-page="${pageIndex}">
        ${page.map(app => this.appIconMarkup(app)).join("")}
      </div>
    `).join("");
    this.el.dock.innerHTML = this.dockIds.map(id => this.appIconMarkup(appsById[id])).join("");
    this.renderDots();
    this.bindAppIcons();
    this.createIcons();
  }

  appIconMarkup(app) {
    const badge = app.id === "messages" ? `<em class="badge">${this.unreadMessages()}</em>` : "";
    return `
      <button class="app-icon" draggable="true" data-app="${app.id}" aria-label="${app.name}">
        ${badge}
        <span class="icon-art" style="background:${app.color}"><i data-lucide="${app.icon}"></i></span>
        <span>${app.name}</span>
      </button>
    `;
  }

  bindAppIcons() {
    $$(".app-icon", this.el.phone).forEach(icon => {
      icon.addEventListener("click", event => {
        if (this.drag.item) return;
        this.openApp(event.currentTarget.dataset.app);
      });
      icon.addEventListener("contextmenu", event => {
        event.preventDefault();
        this.showContextMenu(event, event.currentTarget.dataset.app);
      });
      icon.addEventListener("pointerdown", event => {
        this.drag.timer = setTimeout(() => {
          icon.classList.add("longpress");
          this.haptic();
        }, 550);
      });
      icon.addEventListener("pointerup", () => {
        clearTimeout(this.drag.timer);
        setTimeout(() => icon.classList.remove("longpress"), 1000);
      });
      icon.addEventListener("dragstart", event => {
        this.drag.item = icon;
        icon.classList.add("dragging");
        event.dataTransfer.setData("text/plain", icon.dataset.app);
      });
      icon.addEventListener("dragend", () => {
        icon.classList.remove("dragging");
        this.drag.item = null;
        this.saveAppOrder();
      });
      icon.addEventListener("dragover", event => event.preventDefault());
      icon.addEventListener("drop", event => this.handleDrop(event, icon));
    });
  }

  handleDrop(event, target) {
    event.preventDefault();
    const sourceId = event.dataTransfer.getData("text/plain");
    const targetId = target.dataset.app;
    if (!sourceId || sourceId === targetId) return;
    const source = $(`.app-icon[data-app="${sourceId}"]`, this.el.pages);
    if (!source) {
      this.toast("Dock apps stay pinned");
      return;
    }
    const sourceName = this.getApp(sourceId).name;
    const targetName = this.getApp(targetId).name;
    if (event.shiftKey) {
      this.state.folders.push({ id: uid(), name: `${sourceName} & ${targetName}`, apps: [sourceId, targetId] });
      this.persist("folders", this.state.folders);
      this.toast("Folder created");
      return;
    }
    target.parentElement.insertBefore(source, target);
    this.saveAppOrder();
  }

  saveAppOrder() {
    const order = $$(".app-icon", this.el.pages).map(icon => icon.dataset.app).concat(this.dockIds);
    this.persist("appOrder", order);
    this.toast("Layout saved");
  }

  showContextMenu(event, appId) {
    const app = this.getApp(appId);
    this.el.contextMenu.innerHTML = `
      <button data-action="open">Open ${app.name}</button>
      <button data-action="folder">Create folder</button>
      <button data-action="notify">Test notification</button>
    `;
    const rect = this.el.phone.getBoundingClientRect();
    this.el.contextMenu.style.left = `${event.clientX - rect.left}px`;
    this.el.contextMenu.style.top = `${event.clientY - rect.top}px`;
    this.el.contextMenu.classList.add("open");
    this.el.contextMenu.onclick = menuEvent => {
      const action = menuEvent.target.dataset.action;
      if (action === "open") this.openApp(appId);
      if (action === "folder") this.openFolder(appId);
      if (action === "notify") this.notify(app.name, "This is a simulated notification.");
      this.el.contextMenu.classList.remove("open");
    };
  }

  openFolder(appId) {
    const app = this.getApp(appId);
    const existing = $(".folder-view");
    if (existing) existing.remove();
    const folder = document.createElement("div");
    folder.className = "folder-view";
    folder.innerHTML = `
      <div class="d-flex justify-content-between align-items-center">
        <strong>${app.name} Folder</strong>
        <button class="icon-button" type="button" data-close><i data-lucide="x"></i></button>
      </div>
      <div class="folder-apps">${[app, ...this.state.apps.filter(item => item.id !== appId).slice(0, 5)].map(item => this.appIconMarkup(item)).join("")}</div>
    `;
    this.el.home.append(folder);
    folder.querySelector("[data-close]").addEventListener("click", () => folder.remove());
    this.bindAppIcons();
    this.createIcons();
  }

  renderDots() {
    const count = $$(".app-page", this.el.pages).length;
    this.el.dots.innerHTML = Array.from({ length: count }, (_, index) => `<button class="${index === this.state.currentPage ? "active" : ""}" data-page="${index}" type="button"></button>`).join("");
    $$("button", this.el.dots).forEach(button => button.addEventListener("click", () => {
      this.el.pages.scrollTo({ left: Number(button.dataset.page) * this.el.pages.clientWidth, behavior: "smooth" });
    }));
  }

  getApp(id) {
    return this.state.apps.find(app => app.id === id);
  }

  openApp(id) {
    if (!this.state.unlocked && id !== "camera") this.unlock();
    const app = this.getApp(id);
    if (!app) return;
    this.closeSpotlight();
    this.el.control.classList.remove("open");
    this.state.activeApp = id;
    const template = $("#appWindowTemplate").content.firstElementChild.cloneNode(true);
    $(".app-title", template).textContent = app.name;
    $(".app-back", template).addEventListener("click", () => this.closeApp());
    const body = $(".app-body", template);
    this.el.appLayer.innerHTML = "";
    this.el.appLayer.append(template);
    app.render(body);
    requestAnimationFrame(() => template.classList.add("open"));
    this.createIcons();
    this.haptic();
  }

  closeApp() {
    this.stopCamera();
    const win = $(".app-window", this.el.appLayer);
    if (!win) return;
    win.classList.remove("open");
    setTimeout(() => {
      this.el.appLayer.innerHTML = "";
      this.state.activeApp = null;
    }, 250);
  }

  toggleControl(name) {
    this.state.toggles[name] = !this.state.toggles[name];
    if (name === "airplane" && this.state.toggles.airplane) this.state.toggles.wifi = false;
    if (name === "wifi" && this.state.toggles.wifi) this.state.toggles.airplane = false;
    if (name === "flashlight") this.el.flash.classList.toggle("fire", this.state.toggles.flashlight);
    this.persist("toggles", this.state.toggles);
    this.updateStatus();
    this.toast(`${name} ${this.state.toggles[name] ? "on" : "off"}`);
  }

  notify(title, body) {
    const item = { id: uid(), title, body, time: Date.now() };
    this.state.notifications.unshift(item);
    this.persist("notifications", this.state.notifications);
    this.renderNotifications();
    this.el.island.classList.add("expanded");
    $("#islandTitle").textContent = title;
    $("#islandSub").textContent = body;
    setTimeout(() => this.el.island.classList.remove("expanded"), 2500);
  }

  renderNotifications() {
    const markup = this.state.notifications.slice(0, 5).map(note => `
      <article class="notification">
        <strong>${note.title}</strong>
        <p>${note.body}</p>
      </article>
    `).join("") || `<article class="notification"><strong>No notifications</strong><p>You are all caught up.</p></article>`;
    this.el.notificationPanel.innerHTML = markup;
    this.el.shadeList.innerHTML = markup;
  }

  toggleNotifications() {
    this.el.shade.classList.toggle("open");
    this.el.control.classList.remove("open");
  }

  toast(message) {
    const note = document.createElement("div");
    note.className = "toast-note";
    note.textContent = message;
    this.el.toast.append(note);
    setTimeout(() => note.remove(), 2600);
  }

  haptic() {
    if ("vibrate" in navigator) navigator.vibrate(18);
  }

  createIcons() {
    if (window.lucide) window.lucide.createIcons();
  }

  openSpotlight() {
    this.el.spotlight.classList.add("open");
    this.renderSpotlight();
    setTimeout(() => this.el.spotlightInput.focus(), 50);
  }

  closeSpotlight() {
    this.el.spotlight.classList.remove("open");
    this.el.spotlightInput.value = "";
  }

  renderSpotlight() {
    const query = this.el.spotlightInput.value.toLowerCase();
    const notes = this.store.get("notes", []).filter(note => `${note.title} ${note.body}`.toLowerCase().includes(query));
    const contacts = this.store.get("contacts", []).filter(contact => `${contact.name} ${contact.phone}`.toLowerCase().includes(query));
    const apps = this.state.apps.filter(app => app.name.toLowerCase().includes(query));
    this.el.spotlightResults.innerHTML = [
      ...apps.map(app => `<button class="item-row" data-app="${app.id}"><span>${app.name}</span><i data-lucide="${app.icon}"></i></button>`),
      ...notes.slice(0, 3).map(note => `<div class="item-row"><span>Note: ${note.title}</span><small>${note.body.slice(0, 22)}</small></div>`),
      ...contacts.slice(0, 3).map(contact => `<div class="item-row"><span>${contact.name}</span><small>${contact.phone}</small></div>`)
    ].join("") || `<div class="item-row"><span>No results</span></div>`;
    $$("[data-app]", this.el.spotlightResults).forEach(button => button.addEventListener("click", () => this.openApp(button.dataset.app)));
    this.createIcons();
  }

  registerServiceWorker() {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("sw.js").catch(() => {});
    }
  }

  appBody() {
    return $(".app-body", this.el.appLayer);
  }

  cameraApp() {
    const body = this.appBody();
    body.innerHTML = `
      <div class="camera-view">
        <div class="viewfinder">
          <video id="cameraVideo" autoplay playsinline muted></video>
          <div class="camera-placeholder" id="cameraPlaceholder">Camera permission is optional. If unavailable, capture creates a synthetic photo.</div>
        </div>
        <div class="camera-controls">
          <button class="icon-button" id="cameraFlashBtn" type="button"><i data-lucide="zap"></i></button>
          <button class="shutter" id="shutter" type="button" aria-label="Capture"></button>
          <button class="icon-button" id="switchCamera" type="button"><i data-lucide="refresh-cw"></i></button>
        </div>
      </div>
    `;
    $("#shutter").addEventListener("click", () => this.capturePhoto());
    $("#switchCamera").addEventListener("click", () => {
      this.state.cameraFacing = this.state.cameraFacing === "user" ? "environment" : "user";
      this.startCamera();
    });
    $("#cameraFlashBtn").addEventListener("click", () => this.fireFlash());
    this.startCamera();
  }

  async startCamera() {
    this.stopCamera();
    const video = $("#cameraVideo");
    const placeholder = $("#cameraPlaceholder");
    if (!navigator.mediaDevices?.getUserMedia || !video) return;
    try {
      this.state.cameraStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: this.state.cameraFacing },
        audio: false
      });
      video.srcObject = this.state.cameraStream;
      placeholder.style.display = "none";
    } catch {
      placeholder.textContent = "Webcam unavailable. Synthetic capture is enabled.";
    }
  }

  stopCamera() {
    if (this.state.cameraStream) {
      this.state.cameraStream.getTracks().forEach(track => track.stop());
      this.state.cameraStream = null;
    }
  }

  async capturePhoto() {
    const video = $("#cameraVideo");
    const canvas = document.createElement("canvas");
    canvas.width = 1080;
    canvas.height = 1440;
    const ctx = canvas.getContext("2d");
    if (video?.videoWidth) {
      const ratio = Math.max(canvas.width / video.videoWidth, canvas.height / video.videoHeight);
      const w = video.videoWidth * ratio;
      const h = video.videoHeight * ratio;
      ctx.drawImage(video, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h);
    } else {
      const grd = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
      grd.addColorStop(0, "#74d7ff");
      grd.addColorStop(.45, "#755cff");
      grd.addColorStop(1, "#0a0b15");
      ctx.fillStyle = grd;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = "rgba(255,255,255,.82)";
      ctx.font = "64px -apple-system, Segoe UI";
      ctx.fillText("Simulated Photo", 110, 220);
      ctx.font = "36px -apple-system, Segoe UI";
      ctx.fillText(new Date().toLocaleString(), 110, 290);
    }
    this.fireFlash();
    const photo = { id: uid(), url: canvas.toDataURL("image/jpeg", .9), created: Date.now() };
    await this.store.put("photos", photo);
    this.notify("Camera", "Photo saved to Gallery.");
  }

  fireFlash() {
    this.el.flash.classList.remove("fire");
    void this.el.flash.offsetWidth;
    this.el.flash.classList.add("fire");
  }

  async galleryApp() {
    const body = this.appBody();
    const photos = (await this.store.all("photos")).sort((a, b) => b.created - a.created);
    body.innerHTML = `
      <div class="d-flex gap-2 mb-3">
        <button class="primary-btn" id="openCameraFromGallery">Camera</button>
        <button class="secondary-btn" id="startSlideshow">Slideshow</button>
      </div>
      <div class="gallery-grid">
        ${photos.map(photo => `<button class="photo-tile" data-photo="${photo.id}"><img src="${photo.url}" alt="Captured photo"></button>`).join("") || `<div class="panel">No photos yet. Open Camera and capture one.</div>`}
      </div>
    `;
    $("#openCameraFromGallery").addEventListener("click", () => this.openApp("camera"));
    $("#startSlideshow").addEventListener("click", () => this.slideshow(photos));
    $$(".photo-tile", body).forEach(tile => tile.addEventListener("click", () => this.viewPhoto(tile.dataset.photo, photos)));
  }

  viewPhoto(id, photos) {
    const photo = photos.find(item => item.id === id);
    const body = this.appBody();
    body.innerHTML = `
      <div class="photo-viewer">
        <img src="${photo.url}" alt="Captured photo">
        <div class="d-flex gap-2 mt-3">
          <button class="secondary-btn" id="backGallery">Back</button>
          <button class="danger-btn" id="deletePhoto">Delete</button>
        </div>
      </div>
    `;
    $("#backGallery").addEventListener("click", () => this.galleryApp());
    $("#deletePhoto").addEventListener("click", async () => {
      await this.store.delete("photos", id);
      this.toast("Photo deleted");
      this.galleryApp();
    });
  }

  slideshow(photos) {
    if (!photos.length) return this.toast("No photos for slideshow");
    let index = 0;
    this.viewPhoto(photos[0].id, photos);
    const run = setInterval(() => {
      if (this.state.activeApp !== "gallery") return clearInterval(run);
      index = (index + 1) % photos.length;
      this.viewPhoto(photos[index].id, photos);
    }, 2200);
  }

  calculatorApp() {
    const body = this.appBody();
    const history = this.store.get("calcHistory", []);
    const buttons = ["sin","cos","tan","sqrt","AC","7","8","9","/","DEL","4","5","6","*","pi","1","2","3","-","^","0",".","(",")","+","log","ln","%","="];
    body.innerHTML = `
      <div class="calculator">
        <div class="calc-display">
          <div class="calc-expression">${this.state.calc.expression || "&nbsp;"}</div>
          <div class="calc-result">${this.state.calc.result}</div>
        </div>
        <div class="calc-grid">${buttons.map(value => `<button class="${["/","*","-","+","="].includes(value) ? "op" : ""}" data-calc="${value}">${value}</button>`).join("")}</div>
        <div class="panel"><strong>History</strong><div class="history-list">${history.slice(-8).reverse().map(item => `<span>${item}</span>`).join("") || "<span>No calculations yet</span>"}</div></div>
      </div>
    `;
    $$("[data-calc]", body).forEach(button => button.addEventListener("click", () => this.calcPress(button.dataset.calc)));
  }

  calcPress(value) {
    const calc = this.state.calc;
    if (value === "AC") calc.expression = "";
    else if (value === "DEL") calc.expression = calc.expression.slice(0, -1);
    else if (value === "=") {
      try {
        const js = calc.expression
          .replaceAll("pi", "Math.PI")
          .replaceAll("^", "**")
          .replace(/sqrt\(/g, "Math.sqrt(")
          .replace(/sin\(/g, "Math.sin(")
          .replace(/cos\(/g, "Math.cos(")
          .replace(/tan\(/g, "Math.tan(")
          .replace(/log\(/g, "Math.log10(")
          .replace(/ln\(/g, "Math.log(")
          .replace(/%/g, "/100");
        if (!/^[0-9+\-*/().\sMathPIcosintalgrq%*]+$/.test(js)) throw new Error("Unsafe expression");
        calc.result = String(Function(`"use strict";return (${js})`)()).slice(0, 14);
        const history = this.store.get("calcHistory", []);
        history.push(`${calc.expression} = ${calc.result}`);
        this.persist("calcHistory", history.slice(-40));
      } catch {
        calc.result = "Error";
      }
    } else if (["sin","cos","tan","sqrt","log","ln"].includes(value)) calc.expression += `${value}(`;
    else calc.expression += value;
    this.calculatorApp();
  }

  notesApp() {
    const body = this.appBody();
    const notes = this.store.get("notes", []);
    body.innerHTML = `
      <div class="notes-layout">
        <div class="note-editor panel">
          <input class="field mb-2" id="noteTitle" placeholder="Title">
          <textarea class="field mb-2" id="noteBody" rows="5" placeholder="Write a note"></textarea>
          <button class="primary-btn" id="saveNote">Save Note</button>
        </div>
        <div>${notes.map(note => `<div class="item-row" data-note="${note.id}"><span><strong>${note.title}</strong><br><small>${note.body.slice(0, 60)}</small></span><span><button class="secondary-btn" data-edit="${note.id}">Edit</button> <button class="danger-btn" data-delete="${note.id}">Delete</button></span></div>`).join("") || `<div class="panel">No notes yet.</div>`}</div>
      </div>
    `;
    $("#saveNote").addEventListener("click", () => {
      const title = $("#noteTitle").value.trim() || "Untitled";
      const note = { id: uid(), title, body: $("#noteBody").value, updated: Date.now() };
      notes.unshift(note);
      this.persist("notes", notes);
      this.toast("Note saved");
      this.notesApp();
    });
    $$("[data-edit]", body).forEach(button => button.addEventListener("click", () => {
      const note = notes.find(item => item.id === button.dataset.edit);
      $("#noteTitle").value = note.title;
      $("#noteBody").value = note.body;
      notes.splice(notes.indexOf(note), 1);
      this.persist("notes", notes);
    }));
    $$("[data-delete]", body).forEach(button => button.addEventListener("click", () => {
      this.persist("notes", notes.filter(note => note.id !== button.dataset.delete));
      this.notesApp();
    }));
  }

  calendarApp(monthDate = new Date()) {
    const body = this.appBody();
    const events = this.store.get("events", []);
    const year = monthDate.getFullYear();
    const month = monthDate.getMonth();
    const first = new Date(year, month, 1);
    const days = new Date(year, month + 1, 0).getDate();
    const blanks = first.getDay();
    const todayKey = new Date().toISOString().slice(0, 10);
    const monthName = monthDate.toLocaleDateString([], { month: "long", year: "numeric" });
    const cells = Array.from({ length: blanks }, () => `<div></div>`).concat(
      Array.from({ length: days }, (_, i) => {
        const day = i + 1;
        const key = `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
        return `<button class="day ${key === todayKey ? "today" : ""} ${events.some(e => e.date === key) ? "has-event" : ""}" data-date="${key}">${day}</button>`;
      })
    );
    body.innerHTML = `
      <div class="d-flex justify-content-between align-items-center mb-3">
        <button class="icon-button" id="prevMonth"><i data-lucide="chevron-left"></i></button>
        <strong>${monthName}</strong>
        <button class="icon-button" id="nextMonth"><i data-lucide="chevron-right"></i></button>
      </div>
      <div class="calendar-grid mb-3">${["S","M","T","W","T","F","S"].map(day => `<strong class="text-center">${day}</strong>`).join("")}${cells.join("")}</div>
      <div id="eventList">${events.map(event => `<div class="item-row"><span><strong>${event.title}</strong><br><small>${event.date}</small></span><span><button class="secondary-btn" data-edit-event="${event.id}">Edit</button> <button class="danger-btn" data-event="${event.id}">Delete</button></span></div>`).join("") || `<div class="panel">Tap a date to add an event.</div>`}</div>
    `;
    $("#prevMonth").addEventListener("click", () => this.calendarApp(new Date(year, month - 1, 1)));
    $("#nextMonth").addEventListener("click", () => this.calendarApp(new Date(year, month + 1, 1)));
    $$(".day", body).forEach(day => day.addEventListener("click", () => {
      const title = prompt("Event title", "New Event");
      if (!title) return;
      events.push({ id: uid(), date: day.dataset.date, title });
      this.persist("events", events);
      this.calendarApp(monthDate);
    }));
    $$("[data-event]", body).forEach(button => button.addEventListener("click", () => {
      this.persist("events", events.filter(event => event.id !== button.dataset.event));
      this.calendarApp(monthDate);
    }));
    $$("[data-edit-event]", body).forEach(button => button.addEventListener("click", () => {
      const event = events.find(item => item.id === button.dataset.editEvent);
      const title = prompt("Edit event title", event.title);
      if (!title) return;
      event.title = title;
      this.persist("events", events);
      this.calendarApp(monthDate);
    }));
    this.createIcons();
  }

  weatherApp() {
    const body = this.appBody();
    const forecast = [
      ["Now", "72", "Sun"], ["Fri", "75", "Cloud"], ["Sat", "70", "Rain"], ["Sun", "78", "Sun"], ["Mon", "74", "Wind"]
    ];
    body.innerHTML = `
      <div class="weather-hero mb-3">
        <div>Cupertino</div>
        <div class="weather-temp">72</div>
        <strong>Partly Cloudy</strong>
        <span>Feels like 74. UV moderate. Wind 6 mph.</span>
      </div>
      <div class="forecast">${forecast.map(day => `<div><strong>${day[0]}</strong><br><span>${day[1]}</span><br><small>${day[2]}</small></div>`).join("")}</div>
      <div class="panel mt-3">This is a privacy-friendly simulated weather view with realistic conditions and forecast cards.</div>
    `;
  }

  musicApp() {
    const body = this.appBody();
    const playlist = this.store.get("playlist", []);
    const current = this.store.get("currentTrack", 0);
    body.innerHTML = `
      <div class="music-cover mb-3"><i data-lucide="music"></i></div>
      <div class="text-center mb-3"><strong>${playlist[current]?.name || "No track loaded"}</strong><br><small>${playlist.length} songs in playlist</small></div>
      <input class="field mb-3" id="audioFile" type="file" accept="audio/*" multiple>
      <div class="transport mb-3">
        <button class="icon-button" id="prevTrack"><i data-lucide="skip-back"></i></button>
        <button class="icon-button" id="playPause"><i data-lucide="${this.state.audio.paused ? "play" : "pause"}"></i></button>
        <button class="icon-button" id="nextTrack"><i data-lucide="skip-forward"></i></button>
      </div>
      <div>${playlist.map((track, index) => `<button class="item-row w-100" data-track="${index}"><span>${track.name}</span><small>${index === current ? "Playing" : ""}</small></button>`).join("") || `<div class="panel">Upload audio files to build a playlist.</div>`}</div>
    `;
    $("#audioFile").addEventListener("change", event => {
      const files = Array.from(event.target.files).map(file => ({ id: uid(), name: file.name, url: URL.createObjectURL(file) }));
      this.persist("playlist", playlist.concat(files));
      this.musicApp();
    });
    $("#playPause").addEventListener("click", () => this.toggleMusic());
    $("#prevTrack").addEventListener("click", () => this.changeTrack(-1));
    $("#nextTrack").addEventListener("click", () => this.changeTrack(1));
    $$("[data-track]", body).forEach(button => button.addEventListener("click", () => this.playTrack(Number(button.dataset.track))));
    this.createIcons();
  }

  playTrack(index) {
    const playlist = this.store.get("playlist", []);
    if (!playlist[index]) return;
    this.persist("currentTrack", index);
    this.state.audio.src = playlist[index].url;
    this.state.audio.play().catch(() => this.toast("Tap play again to start audio"));
    this.musicApp();
  }

  toggleMusic() {
    const playlist = this.store.get("playlist", []);
    const current = this.store.get("currentTrack", 0);
    if (!this.state.audio.src && playlist[current]) this.state.audio.src = playlist[current].url;
    if (!this.state.audio.src) return this.toast("Upload a song first");
    if (this.state.audio.paused) this.state.audio.play().catch(() => {});
    else this.state.audio.pause();
    this.musicApp();
  }

  changeTrack(delta) {
    const playlist = this.store.get("playlist", []);
    if (!playlist.length) return;
    const current = this.store.get("currentTrack", 0);
    this.playTrack((current + delta + playlist.length) % playlist.length);
  }

  browserApp() {
    const body = this.appBody();
    const tabs = this.store.get("tabs", [{ id: uid(), title: "Start", url: "https://example.local", content: "Welcome to Safari-style mini browser." }]);
    const active = this.store.get("activeTab", tabs[0].id);
    const tab = tabs.find(item => item.id === active) || tabs[0];
    body.innerHTML = `
      <div class="browser-bar d-flex gap-2 mb-2">
        <input class="field" id="address" value="${tab.url}">
        <button class="primary-btn" id="goBrowser">Go</button>
      </div>
      <div class="tab-strip mb-2">${tabs.map(item => `<button class="tab-chip" data-tab="${item.id}">${item.title}</button>`).join("")}<button class="tab-chip" id="newTab">+</button></div>
      <div class="browser-frame"><div class="browser-page"><h2>${tab.title}</h2><p>${tab.content}</p><p>External pages are represented safely inside the simulator. Try typing any address.</p></div></div>
    `;
    $("#goBrowser").addEventListener("click", () => {
      tab.url = $("#address").value;
      tab.title = new URL(tab.url.startsWith("http") ? tab.url : `https://${tab.url}`).hostname.replace("www.", "");
      tab.content = `Preview for ${tab.url}`;
      this.persist("tabs", tabs);
      this.browserApp();
    });
    $("#newTab").addEventListener("click", () => {
      const newTab = { id: uid(), title: "New Tab", url: "https://new.tab", content: "Blank page" };
      tabs.push(newTab);
      this.persist("tabs", tabs);
      this.persist("activeTab", newTab.id);
      this.browserApp();
    });
    $$("[data-tab]", body).forEach(button => button.addEventListener("click", () => {
      this.persist("activeTab", button.dataset.tab);
      this.browserApp();
    }));
  }

  settingsApp() {
    const body = this.appBody();
    const s = this.state.settings;
    body.innerHTML = `
      <div class="settings-layout">
        <div class="panel">
          <strong>Appearance</strong>
          <div class="d-flex gap-2 mt-2"><button class="secondary-btn" data-theme="dark">Dark</button><button class="secondary-btn" data-theme="light">Light</button></div>
        </div>
        <div class="panel"><strong>Wallpaper</strong><div class="wallpaper-options mt-2">${["aurora","silver","sunset","graphite"].map(name => `<button class="swatch wallpaper-${name}" data-wallpaper="${name}" title="${name}"></button>`).join("")}</div></div>
        <div class="panel"><strong>Accent</strong><div class="accent-options mt-2">${["#4da3ff","#ff4d88","#27d17f","#ffb02e","#8f7cff"].map(color => `<button class="swatch" style="background:${color}" data-accent="${color}"></button>`).join("")}</div></div>
        <label class="panel"><strong>Font Size</strong><input class="form-range mt-2" id="fontScale" type="range" min=".85" max="1.18" step=".01" value="${s.fontScale}"></label>
        <div class="panel"><strong>Device</strong><p class="mb-0">Battery ${this.state.battery}%, storage simulated, offline ${navigator.onLine ? "ready" : "active"}.</p></div>
      </div>
    `;
    $$("[data-theme]", body).forEach(button => button.addEventListener("click", () => {
      s.theme = button.dataset.theme;
      this.persist("settings", s);
      this.applySettings();
    }));
    $$("[data-wallpaper]", body).forEach(button => button.addEventListener("click", () => {
      s.wallpaper = button.dataset.wallpaper;
      this.persist("settings", s);
      this.applySettings();
    }));
    $$("[data-accent]", body).forEach(button => button.addEventListener("click", () => {
      s.accent = button.dataset.accent;
      this.persist("settings", s);
      this.applySettings();
    }));
    $("#fontScale").addEventListener("input", event => {
      s.fontScale = event.target.value;
      this.persist("settings", s);
      this.applySettings();
    });
  }

  messagesApp() {
    const body = this.appBody();
    const messages = this.store.get("messages", [
      { id: uid(), from: "system", text: "Welcome to Messages.", time: Date.now() }
    ]);
    body.innerHTML = `
      <div class="messages-layout">
        <div class="chat-log panel">${messages.map(msg => `<div class="bubble ${msg.from === "me" ? "me" : ""}">${msg.text}</div>`).join("")}</div>
        <div class="message-compose d-flex gap-2">
          <input class="field" id="messageText" placeholder="iMessage">
          <button class="primary-btn" id="sendMessage">Send</button>
        </div>
        <div class="d-flex gap-2"><button class="secondary-btn emoji">:)</button><button class="secondary-btn emoji"><3</button><button class="secondary-btn emoji">!</button></div>
      </div>
    `;
    $("#sendMessage").addEventListener("click", () => {
      const input = $("#messageText");
      if (!input.value.trim()) return;
      messages.push({ id: uid(), from: "me", text: input.value.trim(), time: Date.now() });
      this.persist("messages", messages);
      this.renderHome();
      this.messagesApp();
    });
    $$(".emoji", body).forEach(button => button.addEventListener("click", () => $("#messageText").value += button.textContent));
  }

  unreadMessages() {
    return Math.min(this.store.get("messages", []).filter(msg => msg.from !== "me").length, 9);
  }

  phoneApp() {
    const body = this.appBody();
    const contacts = this.store.get("contacts", []);
    const keys = ["1","2","3","4","5","6","7","8","9","*","0","#"];
    body.innerHTML = `
      <div class="dial-display" id="dialDisplay"></div>
      <div class="dial-grid mb-3">${keys.map(key => `<button data-key="${key}">${key}</button>`).join("")}</div>
      <div class="d-flex justify-content-center gap-3 mb-3"><button class="icon-button" id="backspaceDial"><i data-lucide="delete"></i></button><button class="icon-button" id="callDial" style="background:#27d17f;color:#fff"><i data-lucide="phone"></i></button></div>
      <div>${contacts.map(contact => `<button class="item-row w-100" data-call="${contact.phone}"><span>${contact.name}</span><small>${contact.phone}</small></button>`).join("") || `<div class="panel">Contacts appear here.</div>`}</div>
    `;
    let number = "";
    const update = () => $("#dialDisplay").textContent = number;
    $$("[data-key]", body).forEach(button => button.addEventListener("click", () => { number += button.dataset.key; update(); }));
    $("#backspaceDial").addEventListener("click", () => { number = number.slice(0, -1); update(); });
    $("#callDial").addEventListener("click", () => this.callScreen(number || "Unknown"));
    $$("[data-call]", body).forEach(button => button.addEventListener("click", () => this.callScreen(button.dataset.call)));
    this.createIcons();
  }

  callScreen(number) {
    const body = this.appBody();
    body.innerHTML = `
      <div class="call-screen">
        <div>
          <div class="call-avatar"><i data-lucide="user"></i></div>
          <h2>${number}</h2>
          <p>calling...</p>
          <button class="icon-button" id="endCall" style="background:#ff4d5f;color:#fff"><i data-lucide="phone-off"></i></button>
        </div>
      </div>
    `;
    $("#endCall").addEventListener("click", () => this.phoneApp());
    this.createIcons();
  }

  contactsApp() {
    const body = this.appBody();
    const contacts = this.store.get("contacts", []);
    body.innerHTML = `
      <div class="contacts-layout">
        <div class="panel">
          <input class="field mb-2" id="contactName" placeholder="Name">
          <input class="field mb-2" id="contactPhone" placeholder="Phone">
          <button class="primary-btn" id="saveContact">Save Contact</button>
        </div>
        <div>${contacts.map(contact => `<div class="item-row"><span><strong>${contact.name}</strong><br><small>${contact.phone}</small></span><span><button class="secondary-btn" data-edit-contact="${contact.id}">Edit</button> <button class="danger-btn" data-delete-contact="${contact.id}">Delete</button></span></div>`).join("") || `<div class="panel">No contacts yet.</div>`}</div>
      </div>
    `;
    $("#saveContact").addEventListener("click", () => {
      const name = $("#contactName").value.trim();
      const phone = $("#contactPhone").value.trim();
      if (!name || !phone) return this.toast("Name and phone required");
      contacts.unshift({ id: uid(), name, phone });
      this.persist("contacts", contacts);
      this.contactsApp();
    });
    $$("[data-edit-contact]", body).forEach(button => button.addEventListener("click", () => {
      const contact = contacts.find(item => item.id === button.dataset.editContact);
      $("#contactName").value = contact.name;
      $("#contactPhone").value = contact.phone;
      this.persist("contacts", contacts.filter(item => item.id !== contact.id));
    }));
    $$("[data-delete-contact]", body).forEach(button => button.addEventListener("click", () => {
      this.persist("contacts", contacts.filter(item => item.id !== button.dataset.deleteContact));
      this.contactsApp();
    }));
  }

  clockApp(tab = "world") {
    const body = this.appBody();
    body.innerHTML = `
      <div class="clock-tabs mb-3">
        ${["world","alarm","stopwatch","timer"].map(name => `<button data-clock="${name}">${name}</button>`).join("")}
      </div>
      <div id="clockPane"></div>
    `;
    $$("[data-clock]", body).forEach(button => button.addEventListener("click", () => this.clockApp(button.dataset.clock)));
    const pane = $("#clockPane");
    if (tab === "world") this.worldClock(pane);
    if (tab === "alarm") this.alarmClock(pane);
    if (tab === "stopwatch") this.stopwatch(pane);
    if (tab === "timer") this.timer(pane);
  }

  worldClock(pane) {
    const zones = ["America/Los_Angeles", "America/New_York", "Europe/London", "Asia/Tokyo"];
    pane.innerHTML = zones.map(zone => `<div class="item-row"><span>${zone.split("/").pop().replace("_", " ")}</span><strong>${new Date().toLocaleTimeString([], { timeZone: zone, hour: "2-digit", minute: "2-digit" })}</strong></div>`).join("");
  }

  alarmClock(pane) {
    const alarms = this.store.get("alarms", []);
    pane.innerHTML = `
      <div class="panel mb-2"><input class="field mb-2" id="alarmTime" type="time"><button class="primary-btn" id="addAlarm">Add Alarm</button></div>
      ${alarms.map(alarm => `<div class="item-row"><span>${alarm.time}</span><button class="danger-btn" data-alarm="${alarm.id}">Delete</button></div>`).join("") || `<div class="panel">No alarms.</div>`}
    `;
    $("#addAlarm").addEventListener("click", () => {
      alarms.push({ id: uid(), time: $("#alarmTime").value || "07:00" });
      this.persist("alarms", alarms);
      this.clockApp("alarm");
    });
    $$("[data-alarm]", pane).forEach(button => button.addEventListener("click", () => {
      this.persist("alarms", alarms.filter(alarm => alarm.id !== button.dataset.alarm));
      this.clockApp("alarm");
    }));
  }

  stopwatch(pane) {
    const render = () => {
      const elapsed = this.state.stopwatch.elapsed + (this.state.stopwatch.running ? Date.now() - this.state.stopwatch.startedAt : 0);
      pane.innerHTML = `
        <div class="stopwatch-display">${this.ms(elapsed)}</div>
        <div class="d-flex justify-content-center gap-2"><button class="primary-btn" id="toggleStopwatch">${this.state.stopwatch.running ? "Stop" : "Start"}</button><button class="secondary-btn" id="resetStopwatch">Reset</button></div>
      `;
      $("#toggleStopwatch").onclick = () => {
        if (this.state.stopwatch.running) {
          this.state.stopwatch.elapsed += Date.now() - this.state.stopwatch.startedAt;
          clearInterval(this.state.stopwatch.timer);
        } else {
          this.state.stopwatch.startedAt = Date.now();
          this.state.stopwatch.timer = setInterval(() => this.stopwatch(pane), 250);
        }
        this.state.stopwatch.running = !this.state.stopwatch.running;
        render();
      };
      $("#resetStopwatch").onclick = () => {
        clearInterval(this.state.stopwatch.timer);
        this.state.stopwatch = { running: false, startedAt: 0, elapsed: 0, timer: null };
        render();
      };
    };
    render();
  }

  timer(pane) {
    pane.innerHTML = `
      <div class="timer-display">${this.ms(this.state.timer.remaining)}</div>
      <div class="panel mb-2"><input class="field" id="timerMinutes" type="number" min="1" value="5" placeholder="Minutes"></div>
      <div class="d-flex justify-content-center gap-2"><button class="primary-btn" id="startTimer">Start</button><button class="secondary-btn" id="resetTimer">Reset</button></div>
    `;
    $("#startTimer").onclick = () => {
      clearInterval(this.state.timer.timer);
      this.state.timer.remaining = Number($("#timerMinutes").value || 1) * 60000;
      this.state.timer.timer = setInterval(() => {
        this.state.timer.remaining -= 1000;
        if (this.state.timer.remaining <= 0) {
          clearInterval(this.state.timer.timer);
          this.state.timer.remaining = 0;
          this.notify("Timer", "Timer finished.");
        }
        if (this.state.activeApp === "clock") this.clockApp("timer");
      }, 1000);
    };
    $("#resetTimer").onclick = () => {
      clearInterval(this.state.timer.timer);
      this.state.timer.remaining = 0;
      this.clockApp("timer");
    };
  }

  ms(ms) {
    const total = Math.max(0, Math.floor(ms / 1000));
    const m = String(Math.floor(total / 60)).padStart(2, "0");
    const s = String(total % 60).padStart(2, "0");
    const cs = String(Math.floor((ms % 1000) / 10)).padStart(2, "0");
    return `${m}:${s}.${cs}`;
  }

  async filesApp() {
    const body = this.appBody();
    const files = await this.store.all("files");
    const folders = this.store.get("fileFolders", ["Downloads", "Documents"]);
    body.innerHTML = `
      <div class="files-layout">
        <label class="file-drop">
          <input class="file-input" id="fileUpload" type="file" multiple>
          <span>Tap to upload files into simulated storage</span>
        </label>
        <div class="panel">
          <div class="d-flex gap-2">
            <input class="field" id="folderName" placeholder="New folder">
            <button class="primary-btn" id="addFolder">Add</button>
          </div>
        </div>
        <div>${folders.map(folder => `<div class="panel"><strong>${folder}</strong>${files.filter(file => file.folder === folder).map(file => `<div class="item-row mt-2"><span><strong>${file.name}</strong><br><small>${Math.round(file.size / 1024)} KB</small></span><span><button class="secondary-btn" data-download="${file.id}">Download</button> <button class="danger-btn" data-delete-file="${file.id}">Delete</button></span></div>`).join("") || `<p class="mb-0 mt-2">Empty folder</p>`}</div>`).join("")}</div>
      </div>
    `;
    $("#addFolder").addEventListener("click", () => {
      const name = $("#folderName").value.trim();
      if (!name) return;
      folders.push(name);
      this.persist("fileFolders", [...new Set(folders)]);
      this.filesApp();
    });
    $("#fileUpload").addEventListener("change", async event => {
      for (const file of event.target.files) {
        const data = await this.readFile(file);
        await this.store.put("files", { id: uid(), name: file.name, type: file.type, size: file.size, folder: folders[0], data });
      }
      this.filesApp();
    });
    $$("[data-download]", body).forEach(button => button.addEventListener("click", async () => {
      const file = (await this.store.all("files")).find(item => item.id === button.dataset.download);
      const a = document.createElement("a");
      a.href = file.data;
      a.download = file.name;
      a.click();
    }));
    $$("[data-delete-file]", body).forEach(button => button.addEventListener("click", async () => {
      await this.store.delete("files", button.dataset.deleteFile);
      this.filesApp();
    }));
  }

  readFile(file) {
    return new Promise(resolve => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.readAsDataURL(file);
    });
  }
}

window.addEventListener("DOMContentLoaded", () => {
  window.phoneOS = new PhoneOS();
});
