(function () {
  const scriptEl = document.currentScript;
  const courseSlug = scriptEl?.dataset?.courseSlug;

  const statusEl = () => document.getElementById("player-status");
  const containerEl = () => document.getElementById("h5p-container");

  function setStatus(message) {
    const el = statusEl();
    if (el) {
      el.textContent = message;
      el.hidden = false;
    }
  }

  function hideStatus() {
    const el = statusEl();
    if (el) el.hidden = true;
  }

  function h5pCdn(file) {
    const v = window.LearningTrackingConfig?.h5pVersion || "3.8.0";
    return `https://cdn.jsdelivr.net/npm/h5p-standalone@${v}/dist/${file}`;
  }

  async function markInProgress(courseSlug, profile) {
    try {
      const client = window.LearningAuth.getClient();
      const { data: course } = await client
        .from("courses")
        .select("id")
        .eq("slug", courseSlug)
        .maybeSingle();
      if (!course?.id) return;

      await client
        .from("course_assignments")
        .update({ status: "in_progress" })
        .eq("course_id", course.id)
        .eq("status", "assigned")
        .or(
          `user_id.eq.${profile.id},email.eq.${profile.email}`,
        );
    } catch (e) {
      console.warn("Could not mark in progress", e);
    }
  }

  document.addEventListener("DOMContentLoaded", async () => {
    if (!courseSlug) {
      console.error("h5p-bridge.js requires data-course-slug");
      return;
    }

    const course = window.LearningCourses?.[courseSlug];
    if (!course) {
      setStatus("Unknown course configuration.");
      return;
    }

    await window.LearningAuth.requireSession();

    setStatus("Checking access…");
    try {
      const access = await window.LearningApi.checkAccess(courseSlug);
      if (!access.ok || !access.body.allowed) {
        setStatus(
          access.body.reason === "not_assigned"
            ? "You are not assigned to this lesson. Contact your teacher."
            : "You do not have access to this lesson.",
        );
        return;
      }
    } catch (e) {
      setStatus("Could not verify access. Try again later.");
      console.error(e);
      return;
    }

    const profile = await window.LearningAuth.getProfile();
    const user = await window.LearningAuth.getUser();
    if (!profile || !user?.email) {
      setStatus("Please sign in to continue.");
      return;
    }

    let finishMeta;
    try {
      setStatus("Preparing lesson…");
      finishMeta = await window.LearningApi.fetchFinishToken(courseSlug);
    } catch (e) {
      setStatus(e.message || "Could not start tracked session.");
      console.error(e);
      return;
    }

    const container = containerEl();
    if (!container || !window.H5PStandalone?.H5P) {
      setStatus("Player failed to load.");
      return;
    }

    const displayName = profile.display_name || profile.email.split("@")[0];

    try {
      await new window.H5PStandalone.H5P(container, {
        h5pJsonPath: course.h5pJsonPath,
        frameJs: h5pCdn("frame.bundle.js"),
        frameCss: h5pCdn("styles/h5p.css"),
        id: courseSlug,
        user: { name: displayName, mail: user.email },
        postUserStatistics: true,
        ajax: {
          setFinishedUrl: finishMeta.setFinishedUrl,
        },
      });

      hideStatus();
      let progressMarked = false;

      if (window.H5P?.externalDispatcher) {
        window.H5P.externalDispatcher.on("xAPI", (event) => {
          const verb = event.getVerb?.() || "";
          const verbId = event?.data?.statement?.verb?.id || "";
          const isCompleted =
            verb === "completed" ||
            verbId.endsWith("/completed");

          if (!progressMarked && !isCompleted) {
            progressMarked = true;
            markInProgress(courseSlug, profile);
          }

          if (isCompleted && finishMeta.token) {
            const base = window.LearningAuth.functionsBaseUrl();
            fetch(
              `${base}/xapi-ingest?token=${encodeURIComponent(finishMeta.token)}`,
              {
                method: "POST",
                headers: {
                  "Content-Type": "application/json",
                  apikey: window.LearningTrackingConfig.supabaseAnonKey,
                },
                body: JSON.stringify(event.data?.statement ?? event.data),
              },
            ).catch((err) => console.warn("xAPI ingest failed", err));
          }
        });
      }
    } catch (error) {
      setStatus("The lesson could not load. Try refreshing the page.");
      console.error("H5P player failed to load:", error);
    }
  });
})();