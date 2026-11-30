// Bottone "Random": apre a caso uno dei mini-siti
var projectLinks = [
  './mini-sites/webgameshub/',
  './mini-sites/mangio-tutto/',
  './mini-sites/fanta-ai/',
  './mini-sites/grand-slam/'
];

document.getElementById('surprise-btn').addEventListener('click', function () {
  var pick = projectLinks[Math.floor(Math.random() * projectLinks.length)];
  window.location.href = pick;
});

// Gli occhietti nella navbar seguono il cursore
(function () {
  var eyesSvg = document.getElementById('nav-eyes');
  var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!eyesSvg || reduceMotion) return;

  var pupils = eyesSvg.querySelectorAll('.pupil');
  var centers = [13, 31];

  window.addEventListener('mousemove', function (e) {
    var rect = eyesSvg.getBoundingClientRect();
    var eyeCenterX = rect.left + rect.width / 2;
    var eyeCenterY = rect.top + rect.height / 2;

    var dx = (e.clientX - eyeCenterX) / window.innerWidth;
    var dy = (e.clientY - eyeCenterY) / window.innerHeight;

    var offsetX = Math.max(-2.5, Math.min(2.5, dx * 7));
    var offsetY = Math.max(-3, Math.min(3, dy * 7));

    pupils.forEach(function (pupil, i) {
      pupil.setAttribute('cx', (centers[i] + offsetX).toFixed(2));
      pupil.setAttribute('cy', (13 + offsetY).toFixed(2));
    });
  });
})();