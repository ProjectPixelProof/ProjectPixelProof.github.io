(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const number = (n) => n.toLocaleString("en-US");
  const preview = document.body.classList.contains("homepage");
  // Homepage examples, in display order, with a one-line summary of each question.
  const EXAMPLES = new Map([
    ["profile-guitar-string-count", "How many strings does the guitar have?"],
    [
      "profile-cable-winding-terminal",
      "Starting from the square, which color makes exactly one clockwise turn?",
    ],
    [
      "feedback-breach-relevel-depth",
      "If the red column is removed, what is the water level above the arrow?",
    ],
    [
      "steered-marked-articulation-search",
      "Which island would split in two if its gold-pinned cell were removed?",
    ],
    [
      "feedback-dihedral-composed-match",
      "Which shape is the top one rotated 90° clockwise, then flipped vertically?",
    ],
    [
      "profile-band-checkpoint-count",
      "How many black points are inside the blue band?",
    ],
  ]);
  // Clearer card titles for questions whose recorded title says little about the task.
  const TITLES = new Map([
    [
      "feedback-abductive-gate-selection",
      "Which wedge must flip for the ball to reach the goal color?",
    ],
    [
      "feedback-neighbourhood-parity-cascade",
      "After the rounds, is the number of dark cells odd?",
    ],
  ]);
  const BATCH_SIZE = preview ? 12 : 48;
  const CACHE_SIZE = 32;
  const cache = new Map();
  const state = {
    worlds: [],
    filtered: [],
    selected: null,
    detail: null,
    sample: 0,
    choice: null,
    visible: 0,
    request: 0,
  };
  let requestController = null;
  const filters = [
    "question-search",
    "experiment-filter",
    "profile-filter",
    "generator-filter",
  ];
  const activeSample = () => state.detail.samples[state.sample];
  const selectedHash = () =>
    `world=${encodeURIComponent(state.selected.id)}&sample=${state.sample + 1}`;
  const setHash = () => history.replaceState(null, "", `#${selectedHash()}`);
  const questionSet = () =>
    state.filtered.includes(state.selected) ? state.filtered : state.worlds;

  function updateChoiceStatus() {
    const status = $("choice-status");
    delete status.dataset.match;
    if (state.choice === null) {
      status.textContent = "";
      return;
    }
    if ($("recorded-answer").hidden) {
      status.textContent = "";
    } else {
      const matches = state.choice === String(activeSample().answer);
      status.dataset.match = String(matches);
      status.textContent = matches
        ? "Correct"
        : "Incorrect";
    }
  }

  function resetAnswer() {
    state.choice = null;
    $("recorded-answer").hidden = true;
    $("reveal-answer").setAttribute("aria-expanded", "false");
    $("reveal-answer").textContent = "Click to show answer";
    delete $("reveal-answer").dataset.shown;
    updateChoiceStatus();
  }

  function renderSample() {
    const sample = activeSample();
    $("question-image").src = sample.image;
    $("question-image").alt =
      `Recorded instance ${state.sample + 1} of ${state.selected.title}. Original question follows.`;
    $("question-text").textContent = sample.question;
    $("answer-text").textContent = sample.answer;
    $("sample-buttons").replaceChildren();
    state.detail.samples.forEach((_, index) => {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = index + 1;
      button.setAttribute("aria-label", `Show instance ${index + 1}`);
      button.setAttribute("aria-pressed", String(index === state.sample));
      button.addEventListener("click", () => {
        state.sample = index;
        renderSample();
        setHash();
        $("sample-buttons").children[index].focus({ preventScroll: true });
      });
      $("sample-buttons").append(button);
    });
    resetAnswer();
    $("option-buttons").replaceChildren();
    $("quiz-options").hidden = !sample.options?.length;
    (sample.options || []).forEach((option) => {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = String(option);
      button.setAttribute("aria-pressed", "false");
      button.addEventListener("click", () => {
        state.choice = String(option);
        [...$("option-buttons").children].forEach((b) =>
          b.setAttribute("aria-pressed", String(b === button)),
        );
        // Picking an option reveals the answer straight away.
        $("reveal-answer").click();
      });
      $("option-buttons").append(button);
    });
  }

  async function fetchDetail(world, signal) {
    if (cache.has(world.id)) {
      const detail = cache.get(world.id);
      cache.delete(world.id);
      cache.set(world.id, detail);
      return detail;
    }
    const response = await fetch(world.detail, { signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const detail = await response.json();
    if (
      detail.id !== world.id ||
      !Array.isArray(detail.samples) ||
      detail.samples.length !== world.sampleCount
    )
      throw new Error("Invalid question record");
    cache.set(world.id, detail);
    if (cache.size > CACHE_SIZE) cache.delete(cache.keys().next().value);
    return detail;
  }

  async function openWorld(world, index = 0, updateURL = true) {
    requestController?.abort();
    requestController = new AbortController();
    const request = ++state.request;
    state.selected = world;
    state.detail = null;
    state.sample = Math.max(
      0,
      Math.min(world.sampleCount - 1, Number.isInteger(index) ? index : 0),
    );
    $("world-title").textContent = world.title;
    $("question-dialog").setAttribute("aria-label", world.title);
    $("question-viewer").hidden = true;
    $("quiz-loading").hidden = false;
    $("quiz-error").hidden = true;
    const collection = questionSet();
    $("previous-question").disabled = collection.length < 2;
    $("next-question").disabled = collection.length < 2;
    if (updateURL) setHash();
    document
      .querySelectorAll(".world-card")
      .forEach((card) =>
        card.setAttribute(
          "aria-pressed",
          String(card.dataset.worldId === world.id),
        ),
      );
    if (!$("question-dialog").open) $("question-dialog").showModal();
    $("question-dialog").scrollTop = 0;
    try {
      const detail = await fetchDetail(world, requestController.signal);
      if (request !== state.request || !$("question-dialog").open) return;
      state.detail = detail;
      $("generator-source").href = detail.programs.generator.path;
      $("inverse-source").href = detail.programs.inverse.path;
      document.querySelector(".source-details").open = false;
      renderSample();
      $("question-viewer").hidden = false;
    } catch (error) {
      if (request === state.request && error.name !== "AbortError")
        $("quiz-error").hidden = false;
    } finally {
      if (request === state.request) $("quiz-loading").hidden = true;
    }
  }

  function worldCard(world, example = false) {
    const item = document.createElement("div");
    item.className = "world-item";
    const button = document.createElement("button");
    button.className = "world-card";
    button.type = "button";
    button.dataset.worldId = world.id;
    button.setAttribute(
      "aria-pressed",
      String(state.selected?.id === world.id),
    );
    const image = document.createElement("img");
    image.src = world.image;
    image.alt = "";
    image.loading = "lazy";
    image.decoding = "async";
    const title = document.createElement("span");
    title.className = "card-title";
    title.textContent = (example && EXAMPLES.get(world.id)) || world.title;
    button.append(image, title);
    button.addEventListener("click", () => openWorld(world));
    if (example) {
      // Homepage cards: reveal the answer in place; "More details" opens the full pop-up.
      const reveal = document.createElement("button");
      reveal.type = "button";
      reveal.className = "card-reveal";
      reveal.textContent = "Click to show answer";
      reveal.addEventListener("click", async () => {
        if (reveal.dataset.shown) return;
        try {
          const detail = await fetchDetail(world);
          reveal.dataset.shown = "true";
          reveal.textContent = `Answer: ${detail.samples[0].answer}`;
        } catch {
          reveal.textContent = "Couldn’t load";
        }
      });
      const more = document.createElement("button");
      more.type = "button";
      more.className = "card-more";
      more.textContent = "More details";
      more.addEventListener("click", () => openWorld(world));
      const actions = document.createElement("div");
      actions.className = "card-actions";
      actions.append(reveal, more);
      item.append(button, actions);
      return item;
    }
    item.append(button);
    return item;
  }

  function loadMore() {
    const next = Math.min(state.filtered.length, state.visible + BATCH_SIZE);
    const fragment = document.createDocumentFragment();
    state.filtered
      .slice(state.visible, next)
      .forEach((world) => fragment.append(worldCard(world)));
    $("world-grid").append(fragment);
    state.visible = next;
    $("load-more").hidden = state.visible >= state.filtered.length;
    $("gallery-sentinel").hidden = !state.filtered.length;
  }

  function applyFilters() {
    const query = $("question-search").value.trim().toLowerCase();
    const experiment = $("experiment-filter").value;
    const profile = $("profile-filter").value;
    const generator = $("generator-filter").value;
    state.filtered = state.worlds.filter(
      (world) =>
        (!experiment || world.experiment === experiment) &&
        (!profile ||
          (profile === "none" ? !world.profile : world.profile === profile)) &&
        (!generator || world.generator === generator) &&
        (!query || world.searchText.includes(query)),
    );
    $("filter-count").textContent =
      `${number(state.filtered.length)} of ${number(state.worlds.length)}`;
    $("no-results").hidden = state.filtered.length > 0;
    $("world-grid").replaceChildren();
    state.visible = 0;
    loadMore();
  }

  function resetFilters() {
    filters.forEach((id) => {
      $(id).value = "";
    });
    applyFilters();
  }

  function readHash() {
    if (!location.hash.startsWith("#world=")) {
      if ($("image-dialog").open) $("image-dialog").close();
      if ($("question-dialog").open) $("question-dialog").close();
      return;
    }
    const params = new URLSearchParams(location.hash.slice(1));
    const world = state.worlds.find((w) => w.id === params.get("world"));
    if (world) openWorld(world, Number(params.get("sample") || 1) - 1, false);
  }

  function options(id, values) {
    values.forEach(([value, text]) => {
      const option = document.createElement("option");
      option.value = value;
      option.textContent = text;
      $(id).append(option);
    });
  }

  async function load() {
    $("explorer-loading").hidden = false;
    $("explorer-error").hidden = true;
    try {
      const response = await fetch("data/questions.json");
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = await response.json();
      if (
        data.schemaVersion !== 2 ||
        !Array.isArray(data.worlds) ||
        !data.worlds.length
      )
        throw new Error("Invalid catalog");
      state.worlds = data.worlds;
      state.worlds.forEach((world) => {
        if (TITLES.has(world.id)) world.title = TITLES.get(world.id);
      });
      if (preview) {
        // On the homepage, list questions already shown higher up the page last,
        // so the gallery opens on ones the reader has not seen yet.
        const seen = new Set([
          ...EXAMPLES.keys(),
          "profile-linked-ring-panel",
          "profile-conditioned-fragmented-circle-center-cdefdbd958",
          // swapped out of the opening rows on request
          "steered-trace-regression-trend",
          "steered-corner-parallel-continuation",
          "steered-removable-plug-breach",
          "steered-focal-disc-attribute-match",
          "profile-dash-duty-correspondence",
          "steered-share-difference-reveal",
          "image-support-steered-route-interval-compare-087a2d3a75",
        ]);
        state.worlds = [
          ...data.worlds.filter((world) => !seen.has(world.id)),
          ...data.worlds.filter((world) => seen.has(world.id)),
        ];
      }
      state.worlds.forEach((world) => {
        world.searchText =
          `${world.title} ${world.question} ${(world.additionalQuestions || []).join(" ")} ${world.profile || ""} ${world.generator}`.toLowerCase();
      });
      ["experiment-filter", "profile-filter", "generator-filter"].forEach(
        (id) => {
          while ($(id).options.length > 1) $(id).remove(1);
        },
      );
      options("experiment-filter", [
        ...new Map(state.worlds.map((w) => [w.experiment, w.experimentLabel])),
      ]);
      options(
        "profile-filter",
        [...new Set(state.worlds.map((w) => w.profile).filter(Boolean))]
          .sort()
          .map((p) => [p, p])
          .concat([["none", "No profile"]]),
      );
      options(
        "generator-filter",
        [...new Set(state.worlds.map((w) => w.generator))]
          .sort()
          .map((m) => [m, m]),
      );
      $("explorer").hidden = false;
      if ($("example-grid"))
        $("example-grid").replaceChildren(
          ...[...EXAMPLES.keys()]
            .map((id) => state.worlds.find((world) => world.id === id))
            .filter(Boolean)
            .map((world) => worldCard(world, true)),
        );
      applyFilters();
      readHash();
    } catch (error) {
      $("explorer-error").hidden = false;
      $("explorer").hidden = true;
      console.error("Unable to load question records:", error.message);
    } finally {
      $("explorer-loading").hidden = true;
    }
  }

  filters.forEach((id) =>
    $(id).addEventListener(
      id === "question-search" ? "input" : "change",
      applyFilters,
    ),
  );
  $("reset-filters").addEventListener("click", resetFilters);
  $("retry-load").addEventListener("click", load);
  $("load-more").addEventListener("click", loadMore);
  if (!preview && "IntersectionObserver" in window) {
    const observer = new IntersectionObserver(
      (entries) => {
        // Paper-section navigation must remain stable rather than growing the gallery under its target.
        const viewingPaper =
          location.hash &&
          location.hash !== "#questions" &&
          !location.hash.startsWith("#world=");
        if (
          entries.some((entry) => entry.isIntersecting) &&
          !viewingPaper &&
          !$("question-dialog").open &&
          state.visible < state.filtered.length
        )
          loadMore();
      },
      { rootMargin: "350px" },
    );
    observer.observe($("gallery-sentinel"));
  }
  $("retry-question").addEventListener("click", () =>
    openWorld(state.selected, state.sample, false),
  );
  $("reveal-answer").addEventListener("click", () => {
    if (!state.detail) return;
    // Same behaviour as the homepage cards: the button itself becomes the answer.
    $("recorded-answer").hidden = false;
    $("reveal-answer").setAttribute("aria-expanded", "true");
    $("reveal-answer").dataset.shown = "true";
    $("reveal-answer").textContent = `Answer: ${activeSample().answer}`;
    updateChoiceStatus();
  });
  ["previous-question", "next-question"].forEach((id, i) =>
    $(id).addEventListener("click", () => {
      const collection = questionSet();
      const index =
        (collection.indexOf(state.selected) +
          (i ? 1 : -1) +
          collection.length) %
        collection.length;
      openWorld(collection[index]);
    }),
  );
  $("close-question").addEventListener("click", () =>
    $("question-dialog").close(),
  );
  $("question-dialog").addEventListener("close", () => {
    if ($("question-dialog").open) return;
    state.request++;
    requestController?.abort();
    if (location.hash.startsWith("#world="))
      history.replaceState(null, "", "#questions");
  });
  $("enlarge-image").addEventListener("click", () => {
    if (!state.detail) return;
    $("dialog-title").textContent =
      state.selected.title;
    $("dialog-image").src = activeSample().image;
    $("dialog-image").alt = $("question-image").alt;
    $("dialog-question").textContent = activeSample().question;
    $("image-dialog").showModal();
  });
  $("close-dialog").addEventListener("click", () => $("image-dialog").close());
  ["question-dialog", "image-dialog"].forEach((id) =>
    $(id).addEventListener("click", (event) => {
      if (event.target !== $(id)) return;
      const box = $(id).getBoundingClientRect();
      if (
        event.clientX < box.left ||
        event.clientX > box.right ||
        event.clientY < box.top ||
        event.clientY > box.bottom
      )
        $(id).close();
    }),
  );
  window.addEventListener("hashchange", readHash);
  load();
})();
