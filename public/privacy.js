(function () {
  const closeLink = document.getElementById("closePrivacyBtn");
  if (closeLink) {
    closeLink.addEventListener("click", (e) => {
      e.preventDefault();
      window.close();
    });
  }
})();
