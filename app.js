const appearance = {
  background: "#f4f7fb",
  surface: "#ffffff",
  primary: "#2563eb",
  accent: "#eff6ff",
  text: "#172033",
  muted: "#64748b",
  border: "#dbe3ef",
  cardRadius: "1rem",
  controlRadius: "0.65rem",
  cardShadow: "0 12px 30px rgb(15 23 42 / 8%)",
};

function applyAppearance(theme) {
  const root = document.documentElement;
  root.style.setProperty("--color-background", theme.background);
  root.style.setProperty("--color-surface", theme.surface);
  root.style.setProperty("--color-primary", theme.primary);
  root.style.setProperty("--color-accent", theme.accent);
  root.style.setProperty("--color-text", theme.text);
  root.style.setProperty("--color-muted", theme.muted);
  root.style.setProperty("--color-border", theme.border);
  root.style.setProperty("--radius-card", theme.cardRadius);
  root.style.setProperty("--radius-control", theme.controlRadius);
  root.style.setProperty("--shadow-card", theme.cardShadow);
}

applyAppearance(appearance);

const STORAGE_KEY = "mymusicbook.lessons.v1";
const FORMAT_VERSION = 1;
const YOUTUBE_HOSTS = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "youtu.be",
  "www.youtu.be",
]);

const form = document.querySelector("#lesson-form");
const dateInput = document.querySelector("#lesson-date");
const notesInput = document.querySelector("#lesson-notes");
const videosInput = document.querySelector("#lesson-videos");
const list = document.querySelector("#lesson-list");
const emptyState = document.querySelector("#empty-state");
const status = document.querySelector("#status");
const saveButton = document.querySelector("#save-lesson");
const cancelEditButton = document.querySelector("#cancel-edit");
const lessonDialog = document.querySelector("#lesson-dialog");
const dialogTitle = document.querySelector("#lesson-dialog-title");
const openLessonDialogButton = document.querySelector("#open-lesson-dialog");
const closeLessonDialogButton = document.querySelector("#close-lesson-dialog");
const exportButton = document.querySelector("#export-data");
const shareButton = document.querySelector("#share-whatsapp");
const importButton = document.querySelector("#import-data");
const importFile = document.querySelector("#import-file");

let lessons = [];
let stateReady = false;
let editingId = null;
const youtubeTitleCache = new Map();

function isValidDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function validateYouTubeUrl(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`Not a valid URL: ${value}`);
  }

  if (url.protocol !== "https:" || !YOUTUBE_HOSTS.has(url.hostname.toLowerCase())) {
    throw new Error(`Only HTTPS YouTube video links are allowed: ${value}`);
  }

  const videoId = getYouTubeVideoId(url);
  if (!videoId || !/^[A-Za-z0-9_-]{11}$/.test(videoId)) {
    throw new Error(`That YouTube link does not look like a video: ${value}`);
  }

  return url.href;
}

function getYouTubeVideoId(value) {
  const url = value instanceof URL ? value : new URL(value);
  const hostname = url.hostname.toLowerCase();

  if (hostname === "youtu.be" || hostname === "www.youtu.be") {
    return url.pathname.split("/").filter(Boolean)[0] || null;
  }
  if (url.pathname === "/watch") {
    return url.searchParams.get("v");
  }

  const pathMatch = url.pathname.match(/^\/(?:embed|shorts|live)\/([^/]+)/);
  return pathMatch ? pathMatch[1] : null;
}

function loadYouTubeTitle(videoUrl) {
  if (youtubeTitleCache.has(videoUrl)) {
    return youtubeTitleCache.get(videoUrl);
  }

  const titleRequest = fetch(
    `https://www.youtube.com/oembed?url=${encodeURIComponent(videoUrl)}&format=json`,
  ).then((response) => {
    if (!response.ok) {
      throw new Error(`YouTube title request failed with status ${response.status}.`);
    }
    return response.json();
  }).then((data) => {
    if (!data || typeof data.title !== "string" || !data.title.trim()) {
      throw new Error("YouTube did not return a video title.");
    }
    return data.title.trim();
  }).catch((error) => {
    youtubeTitleCache.delete(videoUrl);
    throw error;
  });

  youtubeTitleCache.set(videoUrl, titleRequest);
  return titleRequest;
}

function createId() {
  if (window.crypto && typeof window.crypto.randomUUID === "function") {
    return window.crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function todayAsDateInputValue() {
  const today = new Date();
  const year = today.getFullYear();
  const month = String(today.getMonth() + 1).padStart(2, "0");
  const day = String(today.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function normalizeLesson(lesson) {
  if (!lesson || typeof lesson !== "object" || !isValidDate(lesson.date)) {
    throw new Error("Every lesson must have a valid date.");
  }
  if (typeof lesson.notes !== "string" || !Array.isArray(lesson.videos)) {
    throw new Error("Each lesson must contain notes and a list of video links.");
  }

  const videos = lesson.videos.map((video) => {
    if (typeof video !== "string") {
      throw new Error("Video links must be text.");
    }
    return validateYouTubeUrl(video);
  });
  const notes = lesson.notes.trim();
  if (!notes && videos.length === 0) {
    throw new Error("Each lesson needs notes or at least one YouTube video link.");
  }

  return {
    id: typeof lesson.id === "string" && lesson.id ? lesson.id : createId(),
    date: lesson.date,
    notes,
    videos,
    createdAt: Number.isFinite(lesson.createdAt)
      ? lesson.createdAt
      : Date.parse(`${lesson.date}T00:00:00Z`),
  };
}

function decodeBackup(data) {
  if (!data || data.version !== FORMAT_VERSION || !Array.isArray(data.lessons)) {
    throw new Error(`Unsupported backup format. Expected version ${FORMAT_VERSION}.`);
  }
  const imported = data.lessons.map(normalizeLesson);
  const ids = new Set(imported.map((lesson) => lesson.id));
  if (ids.size !== imported.length) {
    throw new Error("The backup contains duplicate lesson IDs.");
  }
  return imported;
}

function sortLessons(items) {
  return [...items].sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt);
}

function showStatus(message) {
  status.textContent = message;
}

function createBackupJson() {
  return JSON.stringify({
    version: FORMAT_VERSION,
    lessons: sortLessons(lessons),
  }, null, 2);
}

function renderLessons() {
  list.replaceChildren();
  const sorted = sortLessons(lessons);
  emptyState.hidden = sorted.length > 0;

  sorted.forEach((lesson) => {
    const item = document.createElement("li");
    const article = document.createElement("article");
    const heading = document.createElement("h3");
    const time = document.createElement("time");
    const notes = document.createElement("p");
    const videoList = document.createElement("ul");
    const actions = document.createElement("div");
    const editButton = document.createElement("button");
    const deleteButton = document.createElement("button");

    item.className = "rounded-[var(--radius-control)] border border-[var(--color-border)] bg-[var(--color-surface)] p-4";
    article.className = "grid gap-3";
    heading.className = "text-lg font-semibold";
    heading.textContent = new Date(`${lesson.date}T00:00:00`).toLocaleDateString(undefined, {
      year: "numeric",
      month: "long",
      day: "numeric",
    });
    time.dateTime = lesson.date;
    time.className = "ml-2 text-sm font-normal text-[var(--color-muted)]";
    time.textContent = lesson.date;
    heading.append(" ", time);
    article.append(heading);

    if (lesson.notes) {
      notes.className = "whitespace-pre-wrap leading-6 text-[var(--color-text)]";
      notes.textContent = lesson.notes;
      article.append(notes);
    }

    lesson.videos.forEach((video) => {
      const videoItem = document.createElement("li");
      const videoSection = document.createElement("details");
      const videoTitle = document.createElement("summary");
      const videoContent = document.createElement("div");
      const preview = document.createElement("iframe");
      const link = document.createElement("a");
      const videoId = getYouTubeVideoId(video);
      videoSection.className = "video-section";
      videoTitle.textContent = "Loading YouTube title…";
      videoContent.className = "video-section-content";
      preview.dataset.src = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(videoId)}`;
      preview.title = `YouTube video preview ${videoId}`;
      preview.loading = "lazy";
      preview.className = "aspect-video w-full max-w-xl rounded-[var(--radius-control)] border-0";
      preview.referrerPolicy = "strict-origin-when-cross-origin";
      preview.allow = "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture";
      preview.allowFullscreen = true;
      link.href = video;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.className = "text-sm font-semibold text-[var(--color-primary)] underline underline-offset-4";
      link.textContent = "Open on YouTube";
      videoSection.addEventListener("toggle", () => {
        if (videoSection.open && !preview.hasAttribute("src")) {
          preview.src = preview.dataset.src;
        }
      });
      loadYouTubeTitle(video).then((title) => {
        videoTitle.textContent = title;
        preview.title = `YouTube video: ${title}`;
      }).catch(() => {
        videoTitle.textContent = "Video title unavailable";
        videoTitle.title = `Could not load the YouTube title for video ${videoId}.`;
      });
      videoContent.append(preview, link);
      videoSection.append(videoTitle, videoContent);
      videoItem.append(videoSection);
      videoList.append(videoItem);
    });

    videoList.className = "mt-2 grid gap-4";
    actions.className = "flex flex-wrap gap-2";
    editButton.type = "button";
    editButton.textContent = "Edit";
    editButton.className = "app-button app-button-secondary";
    editButton.addEventListener("click", () => startEditing(lesson));
    deleteButton.type = "button";
    deleteButton.textContent = "Delete";
    deleteButton.className = "app-button app-button-secondary";
    deleteButton.addEventListener("click", () => deleteLesson(lesson.id));
    actions.append(editButton, deleteButton);

    if (lesson.videos.length) {
      article.append(videoList);
    }
    article.append(actions);
    item.append(article);
    list.append(item);
  });
}

function persist(nextLessons, successMessage) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      version: FORMAT_VERSION,
      lessons: nextLessons,
    }));
  } catch (error) {
    showStatus(`Could not save your lessons in this browser: ${error.message}`);
    return false;
  }

  lessons = nextLessons;
  stateReady = true;
  renderLessons();
  showStatus(successMessage);
  return true;
}

function resetForm() {
  form.reset();
  dateInput.value = todayAsDateInputValue();
  editingId = null;
  dialogTitle.textContent = "Add new lesson";
  saveButton.textContent = "Save lesson";
  cancelEditButton.textContent = "Cancel";
}

function startEditing(lesson) {
  if (!stateReady) {
    showStatus("Import a valid backup before editing lessons.");
    return;
  }
  editingId = lesson.id;
  dateInput.value = lesson.date;
  notesInput.value = lesson.notes;
  videosInput.value = lesson.videos.join("\n");
  dialogTitle.textContent = "Edit lesson";
  saveButton.textContent = "Update lesson";
  cancelEditButton.textContent = "Cancel";
  lessonDialog.showModal();
  dateInput.focus();
}

function deleteLesson(id) {
  if (!stateReady || !window.confirm("Delete this lesson?")) {
    return;
  }
  const nextLessons = lessons.filter((lesson) => lesson.id !== id);
  if (persist(nextLessons, "Lesson deleted.")) {
    if (editingId === id) {
      resetForm();
    }
  }
}

form.addEventListener("submit", (event) => {
  event.preventDefault();
  if (!stateReady) {
    showStatus("Your saved data could not be loaded. Import a valid backup to continue.");
    return;
  }

  const notes = notesInput.value.trim();
  const videoValues = videosInput.value.split(/\r?\n/).map((value) => value.trim()).filter(Boolean);
  try {
    const lesson = normalizeLesson({
      id: editingId || createId(),
      date: dateInput.value,
      notes,
      videos: videoValues,
      createdAt: editingId
        ? lessons.find((item) => item.id === editingId).createdAt
        : Date.now(),
    });
    const nextLessons = editingId
      ? lessons.map((item) => item.id === editingId ? lesson : item)
      : [...lessons, lesson];
    if (persist(nextLessons, editingId ? "Lesson updated." : "Lesson saved.")) {
      lessonDialog.close();
    }
  } catch (error) {
    showStatus(error.message);
  }
});

openLessonDialogButton.addEventListener("click", () => {
  if (!stateReady) {
    showStatus("Your saved data could not be loaded. Import a valid backup to continue.");
    return;
  }
  resetForm();
  lessonDialog.showModal();
  dateInput.focus();
});

closeLessonDialogButton.addEventListener("click", () => lessonDialog.close());
cancelEditButton.addEventListener("click", () => lessonDialog.close());
lessonDialog.addEventListener("close", resetForm);
lessonDialog.addEventListener("cancel", (event) => {
  event.preventDefault();
  lessonDialog.close();
});

exportButton.addEventListener("click", () => {
  if (!stateReady) {
    showStatus("There are no loaded lessons to export. Import a valid backup first.");
    return;
  }
  const url = URL.createObjectURL(new Blob([createBackupJson()], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "mymusicbook-backup.json";
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  showStatus("Backup exported.");
});

shareButton.addEventListener("click", () => {
  if (!stateReady) {
    showStatus("Your saved lessons could not be loaded. Import a valid backup before sharing.");
    return;
  }
  if (!navigator.clipboard || typeof navigator.clipboard.writeText !== "function") {
    showStatus("Clipboard access is unavailable. Open the site over HTTPS and try again.");
    return;
  }

  let copyPromise;
  try {
    copyPromise = navigator.clipboard.writeText(createBackupJson());
  } catch (error) {
    showStatus(`Could not copy the backup JSON: ${error.message}`);
    return;
  }

  const whatsappWindow = window.open(
    "https://wa.me/?text=My%20Music%20Book%20lesson%20backup%20(JSON):",
    "_blank",
  );
  if (whatsappWindow) {
    whatsappWindow.opener = null;
  }

  copyPromise.then(() => {
    showStatus(whatsappWindow
      ? "Backup JSON copied. Choose a WhatsApp chat and paste it into the message."
      : "Backup JSON copied, but WhatsApp did not open. Allow pop-ups and try again.");
  }).catch((error) => {
    showStatus(whatsappWindow
      ? `WhatsApp opened, but the JSON could not be copied: ${error.message}`
      : `Could not copy the JSON or open WhatsApp: ${error.message}`);
  });
});

importButton.addEventListener("click", () => importFile.click());

importFile.addEventListener("change", async () => {
  const file = importFile.files && importFile.files[0];
  if (!file) {
    return;
  }

  try {
    const imported = decodeBackup(JSON.parse(await file.text()));
    if (lessons.length && !window.confirm("Importing replaces all lessons currently saved in this browser. Continue?")) {
      return;
    }
    if (persist(imported, `Imported ${imported.length} lesson${imported.length === 1 ? "" : "s"}.`)) {
      resetForm();
    }
  } catch (error) {
    showStatus(`Could not import backup: ${error.message}`);
  } finally {
    importFile.value = "";
  }
});

try {
  const stored = localStorage.getItem(STORAGE_KEY);
  if (stored === null) {
    stateReady = true;
  } else {
    lessons = decodeBackup(JSON.parse(stored));
    stateReady = true;
  }
} catch (error) {
  showStatus(`Could not load saved lessons: ${error.message} You can import a valid backup to replace them.`);
}

resetForm();
renderLessons();
exportButton.disabled = !stateReady;
