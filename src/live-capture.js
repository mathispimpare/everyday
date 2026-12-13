import { eyeCenters } from './alignment.js';
import { analyzeEyes, captureLoop, containRect, displayPoint, estimatePose, guideRect, stableSince } from './capture-guide.js';
import { createDetector, makeCanvas } from './imaging.js';

export function connectLiveCapture({ $, settings, onAuto, canAuto }) {
  const video = $('camera');
  const svg = $('captureOverlay');
  const container = video.parentElement;
  const work = makeCanvas(1);
  let running = false;
  let latest, stability, detectedEyes, referenceURL;

  function renderOverlay() {
    const model = settings();
    const parent = container.getBoundingClientRect();
    const box = video.getBoundingClientRect();
    const content = containRect({
      x: box.left - parent.left, y: box.top - parent.top, width: box.width, height: box.height,
    }, video.videoWidth, video.videoHeight);
    svg.toggleAttribute('hidden', !running || !content);
    if (svg.hasAttribute('hidden')) return;
    svg.setAttribute('viewBox', `0 0 ${parent.width} ${parent.height}`);

    const guide = guideRect(content, model);
    const outline = $('guide');
    outline.toggleAttribute('hidden', !model.guideVisible);
    function attrs(node, values) {
      for (const [name, value] of Object.entries(values)) node.setAttribute(name, value);
    }
    const x = guide.x + guide.width / 2;
    const y = guide.y + guide.height * .39;
    attrs($('headOutline'), { cx: x, cy: guide.y + guide.height / 2, rx: guide.width / 2, ry: guide.height / 2 });
    attrs($('eyeLine'), { x1: x - guide.width * .28, x2: x + guide.width * .28, y1: y, y2: y });

    const crop = $('predictedCrop');
    crop.toggleAttribute('hidden', !model.assistant || !model.predictedCrop || !latest?.crop);
    if (!crop.hasAttribute('hidden')) {
      const points = latest.crop.map(point => displayPoint(point, content, video.videoWidth, video.videoHeight, model.mirror));
      crop.setAttribute('points', points.map(({ x, y }) => `${x},${y}`).join(' '));
      crop.classList.toggle('valid', latest.valid);
    }
    const eyeMarkers = $('liveEyes');
    eyeMarkers.toggleAttribute('hidden', !model.assistant || detectedEyes?.length !== 2);
    if (!eyeMarkers.hasAttribute('hidden')) {
      detectedEyes.forEach((eye, i) => {
        const point = displayPoint(eye, content, video.videoWidth, video.videoHeight, model.mirror);
        attrs(eyeMarkers.children[i], { cx: point.x, cy: point.y });
      });
    }
    attrs($('cameraContentClip'), content);
    const overlay = $('referenceOverlay');
    overlay.toggleAttribute('hidden', !referenceURL);
    if (referenceURL) attrs(overlay, content);
  }

  const feedback = (text, crop = '') => {
    if ($('captureFeedback').textContent !== text) $('captureFeedback').textContent = text;
    if ($('cropFeedback').textContent !== crop) $('cropFeedback').textContent = crop;
  };

  const loop = captureLoop({
    schedule: requestAnimationFrame, cancel: cancelAnimationFrame, getDetector: () => createDetector({ pose: true }),
    onError() {
      latest = stability = detectedEyes = undefined;
      work.width = work.height = 0;
      renderOverlay();
      feedback('Assistant indisponible. La capture manuelle reste disponible.');
    },
    onFrame(detector, time) {
      if (!running || document.hidden || video.readyState < 2) return;
      const width = video.videoWidth;
      const height = video.videoHeight;
      if (!width || !height) return;
      const scale = Math.min(1, 480 / Math.max(width, height));
      const w = Math.max(1, Math.round(width * scale));
      const h = Math.max(1, Math.round(height * scale));
      if (work.width !== w || work.height !== h) {
        work.width = w;
        work.height = h;
      }
      work.getContext('2d').drawImage(video, 0, 0, w, h);
      const { faceLandmarks, facialTransformationMatrixes } = detector.detect(work);
      const eyes = faceLandmarks.length === 1 ? eyeCenters(faceLandmarks[0], width, height) : faceLandmarks.slice(0, 1);
      const model = settings();
      detectedEyes = eyes.length === 2 && eyes.every(eye => Number.isFinite(eye.x) && Number.isFinite(eye.y)) ? eyes : undefined;
      latest = analyzeEyes(eyes, width, height, model, estimatePose(facialTransformationMatrixes?.[0]));
      stability = model.autoCapture && canAuto() ? stableSince(stability, latest, time) : undefined;
      const remaining = stability && Math.ceil(model.autoDelay - (time - stability.since) / 1000);
      feedback(remaining > 0 ? `Reste immobile · ${remaining} s` : latest.feedback,
        latest.valid === undefined ? '' : latest.valid ? 'Recadrage calculé dans l’image.' : 'Recadrage calculé hors image.');
      renderOverlay();
      if (stability && remaining <= 0) onAuto();
    },
  });

  function resetAnalysis() {
    loop.stop();
    work.width = work.height = 0;
    latest = stability = detectedEyes = undefined;
    if (running && settings().assistant) {
      feedback('Initialisation de l’assistant…');
      void loop.start();
    } else feedback('');
    renderOverlay();
  }

  video.addEventListener('resize', renderOverlay);
  new ResizeObserver(renderOverlay).observe(container);
  $('reference').onchange = event => {
    const image = event.target.files[0];
    event.target.value = '';
    if (!image) return;
    if (!image.type.startsWith('image/') || image.size > 20 * 1024 * 1024) {
      feedback('Choisis une image de référence de moins de 20 Mio.');
      return;
    }
    if (referenceURL) URL.revokeObjectURL(referenceURL);
    referenceURL = URL.createObjectURL(image);
    $('referenceOverlay').setAttribute('href', referenceURL);
    $('clearReference').disabled = false;
    renderOverlay();
  };
  $('clearReference').onclick = () => {
    if (referenceURL) URL.revokeObjectURL(referenceURL);
    referenceURL = undefined;
    $('referenceOverlay').removeAttribute('href');
    $('clearReference').disabled = true;
    renderOverlay();
  };

  return {
    start() { running = true; resetAnalysis(); },
    stop() { running = false; resetAnalysis(); },
    refresh(previous) {
      video.classList.toggle('mirrored', settings().mirror);
      stability = undefined;
      if (settings().assistant !== previous.assistant) resetAnalysis();
      else {
        latest = detectedEyes = undefined;
        renderOverlay();
      }
    },
  };
}
