(function () {
  var input = document.getElementById("manualSearch");
  var clearBtn = document.getElementById("clearSearchBtn");
  var matchMeta = document.getElementById("matchMeta");
  var emptyState = document.getElementById("emptyState");
  var chapters = Array.prototype.slice.call(document.querySelectorAll(".chapter"));

  function applyFilter() {
    var q = (input && input.value ? input.value : "").trim().toLowerCase();
    if (clearBtn) clearBtn.classList.toggle("hidden", !q);
    var totalShown = 0;

    chapters.forEach(function (chapter) {
      var entries = Array.prototype.slice.call(chapter.querySelectorAll(".entry"));
      var chapterShown = 0;
      entries.forEach(function (entry) {
        var hay = entry.getAttribute("data-search") || "";
        var ok = !q || hay.indexOf(q) !== -1;
        entry.classList.toggle("hidden", !ok);
        if (ok) {
          chapterShown++;
          totalShown++;
        }
      });
      chapter.classList.toggle("hidden", chapterShown === 0);
    });

    if (matchMeta) {
      if (q) {
        matchMeta.textContent = "Showing " + totalShown + " matching " + (totalShown === 1 ? "guide" : "guides") + ".";
        matchMeta.classList.remove("hidden");
      } else {
        matchMeta.classList.add("hidden");
      }
    }
    if (emptyState) {
      emptyState.classList.toggle("hidden", totalShown > 0);
    }
  }

  if (input) input.addEventListener("input", applyFilter);
  if (clearBtn) {
    clearBtn.addEventListener("click", function () {
      if (input) {
        input.value = "";
        input.focus();
      }
      applyFilter();
    });
  }

  document.addEventListener("click", function (ev) {
    var btn = ev.target && ev.target.closest ? ev.target.closest(".copy-btn") : null;
    if (!btn) return;
    var text = btn.getAttribute("data-copy") || "";
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).catch(function () {});
    }
    var orig = btn.textContent;
    btn.textContent = "Copied";
    window.setTimeout(function () {
      btn.textContent = orig || "Copy";
    }, 1500);
  });
})();
