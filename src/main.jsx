import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import * as THREE from 'three';
import {
  ChevronDown,
  ChevronRight,
  CirclePause,
  CirclePlay,
  FileVideo2,
  FolderOpen,
  Maximize2,
  Minimize2,
  RotateCw,
  SkipBack,
  Volume2,
  VolumeX,
} from 'lucide-react';
import './styles.css';

const GUIDE_DEFAULTS = {
  seam: false,
  seamBlend: true,
  sharpen: true,
  grid: false,
  directions: false,
  poles: false,
  lowerZone: false,
  compare: false,
  shadow: true,
};

const CONTENT_WIDTH = 1536;
const CONTENT_HEIGHT = 751;
const FHD_WIDTH = 1920;
const FHD_HEIGHT = 1080;
const COMPARE_WIDTH = 768;
const COMPARE_HEIGHT = 376;

const clamp = (value, min, max) => Math.min(Math.max(value, min), max);

function healPanoramaEdges(context, contentX, contentWidth, repairWidth = 24, unsafeEdge = 3) {
  const { height } = context.canvas;
  const width = Math.min(repairWidth, Math.floor(contentWidth / 4));
  const leftSafeX = contentX + unsafeEdge;
  const rightSafeX = contentX + contentWidth - unsafeEdge - width;
  const leftSafe = context.getImageData(leftSafeX, 0, width, height);
  const rightSafe = context.getImageData(rightSafeX, 0, width, height);
  const leftOutput = context.getImageData(contentX, 0, width, height);
  const rightOutput = context.getImageData(contentX + contentWidth - width, 0, width, height);
  const stride = width * 4;
  for (let y = 0; y < height; y += 1) {
    const row = y * stride;
    for (let x = 0; x < width; x += 1) {
      const leftIndex = row + x * 4;
      const rightIndex = row + (width - 1 - x) * 4;
      const distance = x / (width - 1);
      const seamStrength = 1 - distance * distance * (3 - 2 * distance);
      for (let channel = 0; channel < 4; channel += 1) {
        const safeLeft = leftSafe.data[leftIndex + channel];
        const safeRight = rightSafe.data[rightIndex + channel];
        const seamValue = (safeLeft + safeRight) * 0.5;
        const currentLeft = leftOutput.data[leftIndex + channel];
        const currentRight = rightOutput.data[rightIndex + channel];
        leftOutput.data[leftIndex + channel] = currentLeft + (seamValue - currentLeft) * seamStrength;
        rightOutput.data[rightIndex + channel] = currentRight + (seamValue - currentRight) * seamStrength;
      }
    }
  }
  context.putImageData(leftOutput, contentX, 0);
  context.putImageData(rightOutput, contentX + contentWidth - width, 0);
}

function addPanoramaGutter(context, gutterWidth) {
  const { width, height } = context.canvas;
  const contentWidth = width - gutterWidth * 2;
  context.drawImage(
    context.canvas,
    gutterWidth + contentWidth - gutterWidth, 0, gutterWidth, height,
    0, 0, gutterWidth, height,
  );
  context.drawImage(
    context.canvas,
    gutterWidth, 0, gutterWidth, height,
    gutterWidth + contentWidth, 0, gutterWidth, height,
  );
}

function drawSourceToPanorama(context, source, rotation, gutterWidth = 0) {
  const width = source.videoWidth || source.naturalWidth;
  const height = source.videoHeight || source.naturalHeight;
  if (!width || !height) return false;
  const isFhdContainer = width === FHD_WIDTH && height === FHD_HEIGHT;
  const sourceWidth = isFhdContainer ? CONTENT_WIDTH : width;
  const sourceHeight = isFhdContainer ? CONTENT_HEIGHT : height;
  const canvas = context.canvas;
  const contentWidth = canvas.width - gutterWidth * 2;
  const quarterTurn = rotation % 2 !== 0;
  const drawWidth = quarterTurn ? canvas.height : contentWidth;
  const drawHeight = quarterTurn ? contentWidth : canvas.height;
  context.clearRect(0, 0, canvas.width, canvas.height);
  context.save();
  context.translate(gutterWidth + contentWidth / 2, canvas.height / 2);
  context.rotate(rotation * Math.PI / 2);
  context.drawImage(
    source, 0, 0, sourceWidth, sourceHeight,
    -drawWidth / 2, -drawHeight / 2, drawWidth, drawHeight,
  );
  context.restore();
  if (gutterWidth > 0) {
    healPanoramaEdges(context, gutterWidth, contentWidth);
    addPanoramaGutter(context, gutterWidth);
  }
  return true;
}

function subscribeToVideoFrames(video, draw) {
  draw();
  if (typeof video.requestVideoFrameCallback === 'function') {
    let stopped = false;
    let handle = 0;
    const update = () => {
      if (stopped) return;
      draw();
      handle = video.requestVideoFrameCallback(update);
    };
    handle = video.requestVideoFrameCallback(update);
    return () => {
      stopped = true;
      if (typeof video.cancelVideoFrameCallback === 'function') video.cancelVideoFrameCallback(handle);
    };
  }
  let frame = 0;
  const update = () => {
    draw();
    frame = requestAnimationFrame(update);
  };
  frame = requestAnimationFrame(update);
  return () => cancelAnimationFrame(frame);
}

function SourcePreview({ media, sourceRotation }) {
  const canvasRef = useRef(null);
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !media) return undefined;
    const context = canvas.getContext('2d');
    let stopVideoFrames = () => {};
    let image;
    const draw = () => {
      const source = media.kind === 'video' ? media.element : image;
      if (source) drawSourceToPanorama(context, source, sourceRotation);
    };
    if (media.kind === 'video') stopVideoFrames = subscribeToVideoFrames(media.element, draw);
    else {
      image = new Image();
      image.onload = draw;
      image.src = media.url;
    }
    return () => {
      stopVideoFrames();
      if (image) image.onload = null;
    };
  }, [media, sourceRotation]);
  return <canvas ref={canvasRef} width={COMPARE_WIDTH} height={COMPARE_HEIGHT} aria-label="回転後の1536×751有効映像" />;
}

function formatTime(seconds) {
  if (!Number.isFinite(seconds)) return '00:00';
  const min = Math.floor(seconds / 60);
  const sec = Math.floor(seconds % 60);
  return `${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
}

function createPlaceholderTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = CONTENT_WIDTH;
  canvas.height = CONTENT_HEIGHT;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#d7dadd';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = 'rgba(41, 48, 56, .22)';
  ctx.lineWidth = 2;
  for (let x = 0; x <= canvas.width; x += 128) {
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, canvas.height); ctx.stroke();
  }
  for (let y = 0; y <= canvas.height; y += 128) {
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(canvas.width, y); ctx.stroke();
  }
  ctx.fillStyle = '#293038';
  ctx.textAlign = 'center';
  ctx.font = '600 76px system-ui, sans-serif';
  ctx.fillText('1536 × 751 ACTIVE AREA', canvas.width / 2, canvas.height / 2 - 10);
  ctx.font = '400 34px system-ui, sans-serif';
  ctx.fillStyle = '#5f6871';
  ctx.fillText('メディアを開いてプレビュー', canvas.width / 2, canvas.height / 2 + 62);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  return texture;
}

function makeLabelTexture(text) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 160;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = 'rgba(20, 24, 28, .82)';
  ctx.roundRect(68, 28, 376, 104, 24);
  ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.font = '600 48px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 256, 80);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function SphereStage({ media, guides, autoRotate, resetToken, sourceRotation, onInteraction }) {
  const hostRef = useRef(null);
  const stateRef = useRef(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return undefined;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#eceeef');
    const camera = new THREE.PerspectiveCamera(34, 1, 0.01, 100);
    const target = new THREE.Vector3(0, 0.86, 0);
    camera.position.set(0, 1.6, 3.85);
    camera.lookAt(target);

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.shadowMap.autoUpdate = false;
    renderer.shadowMap.needsUpdate = true;
    host.appendChild(renderer.domElement);

    const hemi = new THREE.HemisphereLight(0xffffff, 0xa7abb0, 2.2);
    scene.add(hemi);
    const key = new THREE.DirectionalLight(0xffffff, 2.2);
    key.position.set(-3, 5, 4);
    key.castShadow = true;
    scene.add(key);

    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(30, 30),
      new THREE.MeshStandardMaterial({ color: '#c9cbce', roughness: 0.98, metalness: 0 }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);

    const backWall = new THREE.Mesh(
      new THREE.PlaneGeometry(30, 12),
      new THREE.MeshStandardMaterial({ color: '#e6e8ea', roughness: 1, metalness: 0 }),
    );
    backWall.position.set(0, 6, -4.8);
    backWall.receiveShadow = true;
    scene.add(backWall);

    const sphereGroup = new THREE.Group();
    sphereGroup.position.y = 0.86;
    scene.add(sphereGroup);

    const placeholder = createPlaceholderTexture();
    const material = new THREE.MeshBasicMaterial({ map: placeholder, toneMapped: false });
    const sharpenStrength = { value: 0.24 };
    const sharpenTexel = { value: new THREE.Vector2(1 / CONTENT_WIDTH, 1 / CONTENT_HEIGHT) };
    material.userData.sharpenStrength = sharpenStrength;
    material.userData.sharpenTexel = sharpenTexel;
    material.onBeforeCompile = (shader) => {
      shader.uniforms.uSharpenStrength = sharpenStrength;
      shader.uniforms.uSharpenTexel = sharpenTexel;
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <map_pars_fragment>',
        '#include <map_pars_fragment>\nuniform float uSharpenStrength;\nuniform vec2 uSharpenTexel;',
      );
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <map_fragment>',
        `#ifdef USE_MAP
          vec4 sampledDiffuseColor = texture2D( map, vMapUv );
          if ( uSharpenStrength > 0.0 ) {
            vec3 neighbors =
              texture2D( map, vMapUv + vec2( uSharpenTexel.x, 0.0 ) ).rgb +
              texture2D( map, vMapUv - vec2( uSharpenTexel.x, 0.0 ) ).rgb +
              texture2D( map, vMapUv + vec2( 0.0, uSharpenTexel.y ) ).rgb +
              texture2D( map, vMapUv - vec2( 0.0, uSharpenTexel.y ) ).rgb;
            sampledDiffuseColor.rgb = clamp(
              sampledDiffuseColor.rgb * ( 1.0 + 4.0 * uSharpenStrength ) - neighbors * uSharpenStrength,
              0.0,
              1.0
            );
          }
          #ifdef DECODE_VIDEO_TEXTURE
            sampledDiffuseColor = sRGBTransferEOTF( sampledDiffuseColor );
          #endif
          diffuseColor *= sampledDiffuseColor;
        #endif`,
      );
    };
    material.customProgramCacheKey = () => 'sphere-sharpen-v1';
    const sphere = new THREE.Mesh(new THREE.SphereGeometry(0.75, 128, 80), material);
    sphere.rotation.y = -Math.PI / 2;
    sphere.castShadow = true;
    sphereGroup.add(sphere);

    const gridGroup = new THREE.Group();
    const gridMaterial = new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.7, depthTest: true });
    const radius = 0.756;
    for (let lat = -60; lat <= 60; lat += 30) {
      const points = [];
      const phi = THREE.MathUtils.degToRad(lat);
      for (let i = 0; i <= 128; i += 1) {
        const theta = (i / 128) * Math.PI * 2;
        points.push(new THREE.Vector3(radius * Math.cos(phi) * Math.sin(theta), radius * Math.sin(phi), radius * Math.cos(phi) * Math.cos(theta)));
      }
      gridGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(points), gridMaterial));
    }
    for (let lon = 0; lon < 360; lon += 30) {
      const points = [];
      const theta = THREE.MathUtils.degToRad(lon);
      for (let i = 0; i <= 96; i += 1) {
        const phi = -Math.PI / 2 + (i / 96) * Math.PI;
        points.push(new THREE.Vector3(radius * Math.cos(phi) * Math.sin(theta), radius * Math.sin(phi), radius * Math.cos(phi) * Math.cos(theta)));
      }
      gridGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(points), gridMaterial));
    }
    sphereGroup.add(gridGroup);

    const seamPoints = [];
    for (let i = 0; i <= 128; i += 1) {
      const phi = -Math.PI / 2 + (i / 128) * Math.PI;
      seamPoints.push(new THREE.Vector3(0, radius * Math.sin(phi), -radius * Math.cos(phi)));
    }
    const seam = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(seamPoints),
      new THREE.LineBasicMaterial({ color: 0xff3b30, linewidth: 2, depthTest: true }),
    );
    sphereGroup.add(seam);

    const poleGroup = new THREE.Group();
    const poleMaterial = new THREE.MeshBasicMaterial({ color: 0xff9f0a, depthTest: true });
    const poleGeometry = new THREE.SphereGeometry(0.025, 16, 12);
    const north = new THREE.Mesh(poleGeometry, poleMaterial);
    const south = new THREE.Mesh(poleGeometry, poleMaterial);
    north.position.y = radius;
    south.position.y = -radius;
    poleGroup.add(north, south);
    sphereGroup.add(poleGroup);

    const lowerZone = new THREE.Mesh(
      new THREE.SphereGeometry(0.758, 96, 24, 0, Math.PI * 2, 2.35, Math.PI - 2.35),
      new THREE.MeshBasicMaterial({ color: 0xff453a, transparent: true, opacity: 0.28, depthWrite: false }),
    );
    sphereGroup.add(lowerZone);

    const labels = new THREE.Group();
    const labelDefs = [
      ['FRONT', 0], ['RIGHT', Math.PI / 2], ['BACK', Math.PI], ['LEFT', Math.PI * 1.5],
    ];
    labelDefs.forEach(([text, angle]) => {
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: makeLabelTexture(text), transparent: true, depthTest: true }));
      sprite.position.set(Math.sin(angle) * 0.77, 0, Math.cos(angle) * 0.77);
      sprite.scale.set(0.48, 0.15, 1);
      labels.add(sprite);
    });
    sphereGroup.add(labels);

    const pointer = { mode: null, x: 0, y: 0 };
    const velocity = { x: 0, y: 0 };
    const spherical = { radius: camera.position.distanceTo(target) };

    function pointerDown(event) {
      if (event.button !== 0 && event.button !== 2) return;
      pointer.mode = event.button === 0 ? 'rotate' : 'pan';
      pointer.x = event.clientX;
      pointer.y = event.clientY;
      renderer.domElement.setPointerCapture(event.pointerId);
      renderer.domElement.classList.add(pointer.mode === 'rotate' ? 'is-rotating' : 'is-panning');
      onInteraction?.();
    }

    function pointerMove(event) {
      if (!pointer.mode) return;
      const dx = event.clientX - pointer.x;
      const dy = event.clientY - pointer.y;
      pointer.x = event.clientX;
      pointer.y = event.clientY;
      if (pointer.mode === 'rotate') {
        velocity.x = dx * 0.0045;
        velocity.y = dy * 0.0036;
        sphereGroup.rotation.y += velocity.x;
        sphereGroup.rotation.x = clamp(sphereGroup.rotation.x + velocity.y, -0.2, 1.0);
      } else {
        const panScale = spherical.radius * 0.00135;
        const right = new THREE.Vector3().setFromMatrixColumn(camera.matrix, 0);
        const up = new THREE.Vector3().setFromMatrixColumn(camera.matrix, 1);
        const delta = right.multiplyScalar(-dx * panScale).add(up.multiplyScalar(dy * panScale));
        camera.position.add(delta);
        target.add(delta);
      }
    }

    function pointerUp(event) {
      pointer.mode = null;
      renderer.domElement.releasePointerCapture?.(event.pointerId);
      renderer.domElement.classList.remove('is-rotating', 'is-panning');
    }

    function wheel(event) {
      event.preventDefault();
      const direction = new THREE.Vector3().subVectors(camera.position, target).normalize();
      spherical.radius = clamp(spherical.radius * Math.exp(event.deltaY * 0.001), 2.05, 7.5);
      camera.position.copy(target).add(direction.multiplyScalar(spherical.radius));
      onInteraction?.();
    }

    renderer.domElement.addEventListener('pointerdown', pointerDown);
    renderer.domElement.addEventListener('pointermove', pointerMove);
    renderer.domElement.addEventListener('pointerup', pointerUp);
    renderer.domElement.addEventListener('pointercancel', pointerUp);
    renderer.domElement.addEventListener('wheel', wheel, { passive: false });
    renderer.domElement.addEventListener('contextmenu', (event) => event.preventDefault());

    function resize() {
      const width = host.clientWidth;
      const height = host.clientHeight;
      renderer.setSize(width, height, false);
      camera.aspect = width / Math.max(height, 1);
      camera.updateProjectionMatrix();
    }
    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(host);
    resize();

    let frame = 0;
    function animate() {
      frame = requestAnimationFrame(animate);
      if (!pointer.mode) {
        sphereGroup.rotation.y += velocity.x;
        sphereGroup.rotation.x = clamp(sphereGroup.rotation.x + velocity.y, -0.2, 1.0);
        velocity.x *= 0.91;
        velocity.y *= 0.88;
      }
      if (stateRef.current?.autoRotate && !pointer.mode) sphereGroup.rotation.y += 0.0022;
      camera.lookAt(target);
      renderer.render(scene, camera);
    }
    animate();

    stateRef.current = {
      scene, camera, target, sphere, sphereGroup, gridGroup, seam, poleGroup, lowerZone, labels,
      material, placeholder, renderer, spherical,
      autoRotate,
      reset() {
        sphereGroup.rotation.set(0, 0, 0);
        velocity.x = 0; velocity.y = 0;
        target.set(0, 0.86, 0);
        camera.position.set(0, 1.6, 3.85);
        spherical.radius = camera.position.distanceTo(target);
      },
    };

    return () => {
      cancelAnimationFrame(frame);
      resizeObserver.disconnect();
      renderer.domElement.removeEventListener('pointerdown', pointerDown);
      renderer.domElement.removeEventListener('pointermove', pointerMove);
      renderer.domElement.removeEventListener('pointerup', pointerUp);
      renderer.domElement.removeEventListener('pointercancel', pointerUp);
      renderer.domElement.removeEventListener('wheel', wheel);
      placeholder.dispose();
      renderer.dispose();
      host.removeChild(renderer.domElement);
      stateRef.current = null;
    };
  }, [onInteraction]);

  useEffect(() => {
    if (!stateRef.current) return;
    stateRef.current.autoRotate = autoRotate;
  }, [autoRotate]);

  useEffect(() => {
    if (!stateRef.current) return;
    stateRef.current.seam.visible = guides.seam;
    stateRef.current.gridGroup.visible = guides.grid;
    stateRef.current.labels.visible = guides.directions;
    stateRef.current.poleGroup.visible = guides.poles;
    stateRef.current.lowerZone.visible = guides.lowerZone;
    stateRef.current.sphere.castShadow = guides.shadow;
    stateRef.current.material.userData.sharpenStrength.value = guides.sharpen ? 0.24 : 0;
    stateRef.current.renderer.shadowMap.needsUpdate = true;
  }, [guides]);

  useEffect(() => {
    stateRef.current?.reset();
  }, [resetToken]);

  useEffect(() => {
    const state = stateRef.current;
    if (!state || !media) return undefined;
    const canvas = document.createElement('canvas');
    const seamGutter = guides.seamBlend ? 8 : 0;
    canvas.width = CONTENT_WIDTH + seamGutter * 2;
    canvas.height = CONTENT_HEIGHT;
    const context = canvas.getContext('2d');
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.minFilter = THREE.LinearFilter;
    texture.magFilter = THREE.LinearFilter;
    texture.anisotropy = Math.min(8, state.renderer.capabilities.getMaxAnisotropy());
    texture.wrapS = THREE.ClampToEdgeWrapping;
    texture.repeat.x = CONTENT_WIDTH / canvas.width;
    texture.offset.x = seamGutter / canvas.width;
    texture.flipY = true;
    state.material.userData.sharpenTexel.value.set(1 / canvas.width, 1 / canvas.height);
    state.material.map = texture;
    state.material.needsUpdate = true;
    let stopVideoFrames = () => {};
    let image;
    const draw = () => {
      const source = media.kind === 'video' ? media.element : image;
      if (source && drawSourceToPanorama(context, source, sourceRotation, seamGutter)) texture.needsUpdate = true;
    };
    if (media.kind === 'video') stopVideoFrames = subscribeToVideoFrames(media.element, draw);
    else {
      image = new Image();
      image.onload = draw;
      image.src = media.url;
    }
    return () => {
      stopVideoFrames();
      if (image) image.onload = null;
      texture.dispose();
    };
  }, [media, sourceRotation, guides.seamBlend]);

  return <div ref={hostRef} className="stage" aria-label="球体プレビュー" />;
}

function Toggle({ checked, onChange, label }) {
  return (
    <label className="toggle-row">
      <span>{label}</span>
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} />
      <span className="switch" aria-hidden="true"><span /></span>
    </label>
  );
}

function App() {
  const inputRef = useRef(null);
  const [media, setMedia] = useState(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [duration, setDuration] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);
  const [muted, setMuted] = useState(false);
  const [loop, setLoop] = useState(true);
  const [autoRotate, setAutoRotate] = useState(false);
  const [guides, setGuides] = useState(GUIDE_DEFAULTS);
  const [guideOpen, setGuideOpen] = useState(true);
  const [resetToken, setResetToken] = useState(0);
  const [sourceRotation, setSourceRotation] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);

  const updateGuide = (key, value) => setGuides((current) => ({ ...current, [key]: value }));
  const stopAutoRotate = useCallback(() => setAutoRotate(false), []);

  const openFile = (file) => {
    if (!file) return;
    setSourceRotation(0);
    if (media?.url) URL.revokeObjectURL(media.url);
    const url = URL.createObjectURL(file);
    if (file.type.startsWith('video/')) {
      const video = document.createElement('video');
      video.src = url;
      video.loop = loop;
      video.muted = muted;
      video.playsInline = true;
      video.preload = 'metadata';
      video.addEventListener('loadedmetadata', () => setDuration(video.duration || 0));
      video.addEventListener('timeupdate', () => setCurrentTime(video.currentTime || 0));
      video.addEventListener('play', () => setIsPlaying(true));
      video.addEventListener('pause', () => setIsPlaying(false));
      setMedia({ kind: 'video', url, element: video, name: file.name });
      video.play().catch(() => {});
    } else if (file.type.startsWith('image/')) {
      setMedia({ kind: 'image', url, name: file.name });
      setDuration(0); setCurrentTime(0); setIsPlaying(false);
    }
  };

  useEffect(() => {
    if (media?.kind === 'video') media.element.loop = loop;
  }, [loop, media]);

  useEffect(() => {
    if (media?.kind === 'video') media.element.muted = muted;
  }, [muted, media]);

  useEffect(() => () => { if (media?.url) URL.revokeObjectURL(media.url); }, [media]);

  const togglePlayback = () => {
    if (media?.kind !== 'video') return;
    if (media.element.paused) media.element.play().catch(() => {});
    else media.element.pause();
  };

  const seek = (value) => {
    if (media?.kind !== 'video') return;
    media.element.currentTime = Number(value);
    setCurrentTime(Number(value));
  };

  const toggleFullscreen = async () => {
    if (!document.fullscreenElement) await document.documentElement.requestFullscreen?.();
    else await document.exitFullscreen?.();
  };

  useEffect(() => {
    const update = () => setFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', update);
    return () => document.removeEventListener('fullscreenchange', update);
  }, []);


  return (
    <main
      className={`app ${dragging ? 'is-file-dragging' : ''}`}
      onDragEnter={(event) => { event.preventDefault(); setDragging(true); }}
      onDragOver={(event) => event.preventDefault()}
      onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setDragging(false); }}
      onDrop={(event) => { event.preventDefault(); setDragging(false); openFile(event.dataTransfer.files?.[0]); }}
    >
      <header className="topbar">
        <div className="brand"><span className="brand-orbit" aria-hidden="true" /><strong>Sphere Preview</strong></div>
        <div className="file-meta" title={media?.name}>{media?.name || '1536×751映像、またはFHD納品ファイルを読み込んでください'}</div>
        <button className="primary-button" onClick={() => inputRef.current?.click()}>
          <FolderOpen size={18} />メディアを開く
        </button>
        <input ref={inputRef} hidden type="file" accept="video/mp4,video/webm,image/png,image/jpeg,image/webp" onChange={(event) => openFile(event.target.files?.[0])} />
      </header>

      <section className="workspace">
        <div className="canvas-area">
          <SphereStage media={media} guides={guides} autoRotate={autoRotate} resetToken={resetToken} sourceRotation={sourceRotation} onInteraction={stopAutoRotate} />

          {!media && (
            <button className="empty-action" onClick={() => inputRef.current?.click()}>
              <FileVideo2 size={26} /><span>映像をドロップ</span><small>1536×751 / FHD左上配置・MP4・PNG・JPEG</small>
            </button>
          )}

          {guides.compare && media && (
            <div className="compare-panel">
              <div className="compare-title">1536×751 有効映像</div>
              <SourcePreview media={media} sourceRotation={sourceRotation} />
            </div>
          )}

          <div className="interaction-hint" aria-hidden="true">
            <span>左ドラッグ：回転</span><span>右ドラッグ：パン</span><span>ホイール：ズーム</span>
          </div>
        </div>

        <aside className={`inspector ${guideOpen ? 'is-open' : ''}`}>
          <button className="inspector-heading" onClick={() => setGuideOpen((value) => !value)} aria-expanded={guideOpen}>
            <span>表示ガイド</span>{guideOpen ? <ChevronDown size={17} /> : <ChevronRight size={17} />}
          </button>
          {guideOpen && <div className="guide-list">
            <Toggle label="シャープ表示" checked={guides.sharpen} onChange={(value) => updateGuide('sharpen', value)} />
            <Toggle label="シーム補正" checked={guides.seamBlend} onChange={(value) => updateGuide('seamBlend', value)} />
            <Toggle label="シーム表示" checked={guides.seam} onChange={(value) => updateGuide('seam', value)} />
            <Toggle label="緯度経度グリッド" checked={guides.grid} onChange={(value) => updateGuide('grid', value)} />
            <Toggle label="方位ラベル" checked={guides.directions} onChange={(value) => updateGuide('directions', value)} />
            <Toggle label="極点" checked={guides.poles} onChange={(value) => updateGuide('poles', value)} />
            <Toggle label="下部注意領域" checked={guides.lowerZone} onChange={(value) => updateGuide('lowerZone', value)} />
            <Toggle label="有効映像比較" checked={guides.compare} onChange={(value) => updateGuide('compare', value)} />
            <Toggle label={'\u63A5\u5730\u5F71'} checked={guides.shadow} onChange={(value) => updateGuide('shadow', value)} />
            <div className="guide-divider" />
            <Toggle label="自動回転" checked={autoRotate} onChange={setAutoRotate} />
          </div>}
        </aside>
      </section>

      <footer className="transport">
        <div className="playback-buttons">
          <button className="icon-button main-play" onClick={togglePlayback} disabled={media?.kind !== 'video'} aria-label={isPlaying ? '一時停止' : '再生'}>
            {isPlaying ? <CirclePause size={27} /> : <CirclePlay size={27} />}
          </button>
          <button className="icon-button" onClick={() => seek(0)} disabled={media?.kind !== 'video'} aria-label="先頭へ戻る"><SkipBack size={19} /></button>
        </div>
        <span className="timecode">{formatTime(currentTime)} <i>/</i> {formatTime(duration)}</span>
        <input className="timeline" type="range" min="0" max={duration || 1} step="0.01" value={currentTime} onChange={(event) => seek(event.target.value)} disabled={media?.kind !== 'video'} aria-label="再生位置" />
        <button className={`icon-button ${muted ? '' : 'is-active'}`} onClick={() => setMuted((value) => !value)} aria-label={muted ? 'ミュート解除' : 'ミュート'}>
          {muted ? <VolumeX size={20} /> : <Volume2 size={20} />}
        </button>
        <button className={`icon-button ${loop ? 'is-active' : ''}`} onClick={() => setLoop((value) => !value)} aria-label="ループ"><span className="reset-mark">LOOP</span></button>
        <button className="icon-button" onClick={() => setSourceRotation((value) => (value + 1) % 4)} aria-label={'\u539F\u753B\u3092\u6642\u8A08\u56DE\u308A\u306B90\u5EA6\u56DE\u8EE2'} title={'\u539F\u753B\u3092\u6642\u8A08\u56DE\u308A\u306B90\u5EA6\u56DE\u8EE2'}><RotateCw size={19} /></button>
        <button className="icon-button" onClick={() => setResetToken((value) => value + 1)} aria-label="表示をリセット"><span className="reset-mark">0°</span></button>
        <button className="icon-button" onClick={toggleFullscreen} aria-label="全画面表示">{fullscreen ? <Minimize2 size={19} /> : <Maximize2 size={19} />}</button>
      </footer>

      {dragging && <div className="drop-overlay"><FileVideo2 size={42} /><strong>ここにドロップして開く</strong></div>}
    </main>
  );
}

createRoot(document.getElementById('root')).render(<App />);
