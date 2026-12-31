type Brush = CanvasRenderingContext2D;
const tau = Math.PI * 2;

// All panels use a 1024 mm nominal circumference with the join at the
// nape side. The mapping stays continuous as the cloth solver folds it.
function petalRing(c: Brush, n: number, reach: number, girth: number, ink: string) {
  c.fillStyle = ink;
  for (let j = 0; j < n; j++) {
    c.rotate(tau / n);
    c.beginPath();
    c.ellipse(0, reach * .56, girth, reach * .47, 0, 0, tau);
    c.fill();
    c.stroke();
  }
}

export function frenchApron(c: Brush) {
  for (const y of [350, 308]) {
    c.fillStyle = '#fff9ef'; c.fillRect(0, y, 1024, 34);
    for (let x = 8; x < 1024; x += 16) {
      c.fillStyle = '#fff9ef';
      c.beginPath(); c.arc(x, y + 33, 8, 0, Math.PI); c.fill();
      c.fillStyle = '#ae99ad';
      c.beginPath(); c.arc(x,y+29,2.6,0,tau); c.fill();
      c.fillStyle = '#e9d5d9'; c.fillRect(x - 2, y, 4, 24);
    }
    c.fillStyle = '#cea4b7'; c.fillRect(0,y-5,1024,7);
    c.fillStyle = '#fff6ed'; c.fillRect(0,y-12,1024,3);
  }
  // Rounded apron edged with a pleated frill and fine ribbon piping.
  const apron = new Path2D('M419 0 Q384 75 388 157 C388 309 636 309 636 157 Q640 75 605 0 Z');
  c.lineCap = 'round'; c.lineWidth = 50; c.strokeStyle = '#0003'; c.stroke(apron);
  c.lineWidth = 39; c.strokeStyle = '#eddddf'; c.stroke(apron);
  c.setLineDash([1.5, 11]); c.lineWidth = 34; c.lineCap = 'butt'; c.strokeStyle = '#fffef9'; c.stroke(apron);
  c.setLineDash([]); c.lineWidth = 7; c.strokeStyle = '#b87792'; c.stroke(apron);
  c.fillStyle = '#fff9f1'; c.fill(apron);
  c.fillStyle = '#dfaabc'; c.fillRect(0,0,1024,40);
  c.fillStyle = '#fbe1dc'; c.fillRect(0,3,1024,2); c.fillRect(0,36,1024,2);
  for (const x of [406, 618]) {
    c.save(); c.translate(x, 52);
    c.strokeStyle = '#b97798'; c.lineWidth = 1.8;
    petalRing(c, 8, 14, 3.6, '#e29fba'); c.restore();
  }
}

export function blazerHem(c: Brush) {
  c.fillStyle = '#11111a'; c.fillRect(0,0,1024,24);
  c.fillStyle = '#424050'; c.fillRect(0,21,1024,2);
  c.lineWidth = 2; c.strokeStyle = '#0b0b12';
  for (const x of [390,634]) {
    c.beginPath(); c.moveTo(x,24); c.lineTo(x,384); c.stroke();
  }
  c.fillStyle = '#09071266'; c.fillRect(0,378,1024,2);
}
