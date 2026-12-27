/** Fades the splash in index.html out over the app. Safe to call again. */
export function dismissSplash() {
  const splash = document.getElementById('splash')
  if (!splash || splash.classList.contains('leave')) return
  splash.classList.add('leave')
  setTimeout(() => splash.remove(), 250)
}
