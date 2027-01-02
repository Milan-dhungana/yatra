import * as THREE from 'three';

/**
 * Original procedural Kathmandu cultural textures generated via HTML5 Canvas.
 * Keeps assets lightweight, crisp, and free of third-party rips.
 */

export function createPrayerFlagTexture(colorHex: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = colorHex;
  g.fillRect(0, 0, 128, 128);

  const ink = colorHex.toLowerCase() === '#e8e8e8' ? '#2c2f33' : 'rgba(20,18,16,0.62)';
  g.strokeStyle = ink;
  g.fillStyle = ink;
  g.lineWidth = 3;
  g.strokeRect(8, 8, 112, 112);

  // Stylized mantra script lines
  for (let row = 0; row < 6; row++) {
    const y = 20 + row * 16;
    if (row >= 2 && row <= 3) {
      g.fillRect(16, y, 22, 3);
      g.fillRect(90, y, 22, 3);
    } else {
      for (let x = 16; x < 108; x += 12) {
        g.fillRect(x, y, 8 - ((x + row) % 3), 3);
      }
    }
  }
  // Stylized Lungta (wind-horse) silhouette in center
  g.beginPath();
  g.ellipse(64, 62, 16, 8, -0.08, 0, Math.PI * 2);
  g.fill();
  g.beginPath();
  g.moveTo(76, 58);
  g.lineTo(84, 46);
  g.lineTo(90, 50);
  g.lineTo(81, 62);
  g.closePath();
  g.fill();
  // Legs + tail
  g.fillRect(50, 66, 3, 14);
  g.fillRect(59, 67, 3, 13);
  g.fillRect(69, 67, 3, 13);
  g.fillRect(76, 65, 3, 14);
  g.fillRect(42, 58, 8, 3);
  // Flaming jewel emblem on back
  g.beginPath();
  g.arc(64, 47, 5, 0, Math.PI * 2);
  g.fill();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export function createCarvedWoodLatticeTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#2c1910';
  g.fillRect(0, 0, 256, 256);

  // Outer carved Newari frame
  g.strokeStyle = '#6c3e24';
  g.lineWidth = 18;
  g.strokeRect(9, 9, 238, 238);
  g.strokeStyle = '#9a623c';
  g.lineWidth = 4;
  g.strokeRect(20, 20, 216, 216);

  // San Jhya diamond latticework
  g.strokeStyle = '#5a331d';
  g.lineWidth = 5;
  for (let i = -256; i <= 512; i += 24) {
    g.beginPath();
    g.moveTo(i, 24);
    g.lineTo(i + 208, 232);
    g.stroke();
    g.beginPath();
    g.moveTo(i + 208, 24);
    g.lineTo(i, 232);
    g.stroke();
  }
  // Center Mullion & Rosette
  g.fillStyle = '#734227';
  g.fillRect(118, 24, 20, 208);
  g.strokeStyle = '#c49354';
  g.lineWidth = 3;
  g.beginPath();
  g.arc(128, 128, 22, 0, Math.PI * 2);
  g.stroke();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export function createNepaliTinSignTexture(variant: 'momo' | 'shop' | 'heritage'): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const g = c.getContext('2d')!;

  if (variant === 'momo') {
    g.fillStyle = '#d3a22e';
    g.fillRect(0, 0, 512, 256);
    g.strokeStyle = '#6e1d16';
    g.lineWidth = 14;
    g.strokeRect(10, 10, 492, 236);
    g.fillStyle = '#6e1d16';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = '900 72px Arial, sans-serif';
    g.fillText("IT'S MOMO,", 256, 92);
    g.fillText('NOT MOMOs', 256, 174);
    // Subtle weathering speckles
    for (let i = 0; i < 180; i++) {
      g.fillStyle = i % 2 ? 'rgba(90,42,20,0.16)' : 'rgba(255,245,210,0.14)';
      g.fillRect((i * 73) % 512, (i * 137) % 256, 4 + (i % 7), 3 + (i % 5));
    }
  } else if (variant === 'heritage') {
    g.fillStyle = '#7e251d';
    g.fillRect(0, 0, 512, 256);
    g.strokeStyle = '#e7bd69';
    g.lineWidth = 10;
    g.strokeRect(10, 10, 492, 236);
    g.fillStyle = '#f8eed6';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = 'bold 68px "Tiro Devanagari Hindi", "Noto Sans Devanagari", sans-serif';
    g.fillText('वसन्तपुर दरबार', 256, 102);
    g.fillStyle = '#f1cb78';
    g.font = 'bold 28px "Mukta", Arial, sans-serif';
    g.fillText('HERITAGE ZONE · NO HORNS', 256, 184);
  } else {
    g.fillStyle = '#24493e';
    g.fillRect(0, 0, 512, 256);
    g.fillStyle = '#9d3f2b';
    g.fillRect(0, 0, 512, 22);
    g.strokeStyle = '#e7bd69';
    g.lineWidth = 10;
    g.strokeRect(10, 10, 492, 236);
    g.fillStyle = '#f4e5c3';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = 'bold 74px "Tiro Devanagari Hindi", "Noto Sans Devanagari", sans-serif';
    g.fillText('चिया · खाजा घर', 256, 108);
    g.fillStyle = '#e8bd6c';
    g.font = 'bold 26px "Mukta", Arial, sans-serif';
    g.fillText('CHIYA · MOMO · GROCERIES', 256, 192);
  }

  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
