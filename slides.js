/* Minimal 2-Slide Switcher (Tola & Tulio) */

const slides = Array.from(document.querySelectorAll(".slide"));
const buttons = Array.from(document.querySelectorAll(".dot-btn"));
let current = 0;

function showSlide(idx) {
  current = Math.max(0, Math.min(slides.length - 1, idx));
  slides.forEach((s, i) => s.classList.toggle("is-active", i === current));
  buttons.forEach((b, i) => b.classList.toggle("is-active", i === current));
}

buttons.forEach(btn => {
  btn.addEventListener("click", () => showSlide(Number(btn.dataset.slide)));
});

document.addEventListener("keydown", (e) => {
  if (e.code === "ArrowRight" || e.code === "Space") {
    e.preventDefault();
    showSlide((current + 1) % slides.length);
  } else if (e.code === "ArrowLeft") {
    e.preventDefault();
    showSlide((current - 1 + slides.length) % slides.length);
  }
});
