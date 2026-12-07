
    // Initialize particles
    const particleCount = 20;
    const particlesDiv = document.getElementById('particles');
    for (let i = 0; i < particleCount; i++) {
      const p = document.createElement('div');
      p.className = 'particle';
      p.style.left = Math.random() * 100 + '%';
      p.style.top = Math.random() * 100 + '%';
      p.style.animationDelay = (Math.random() * 8) + 's';
      p.style.animationDuration = (Math.random() * 4 + 6) + 's';
      particlesDiv.appendChild(p);
    }

    // Canvas background - custom glitch lines
    const canvas = document.getElementById('bg-canvas');
    const ctx = canvas.getContext('2d');
    function resizeCanvas() {
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
    }
    resizeCanvas();
    window.addEventListener('resize', resizeCanvas);

    const lines = [];
    for (let i = 0; i < 15; i++) {
      lines.push({
        x1: Math.random() * canvas.width,
        y1: Math.random() * canvas.height,
        x2: Math.random() * canvas.width,
        y2: Math.random() * canvas.height,
        color: `rgba(34,211,255,${Math.random() * 0.4 + 0.1})`,
        thickness: Math.random() * 2 + 0.5
      });
    }

    function drawCanvas() {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = '#05080e';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      
      lines.forEach(line => {
        ctx.beginPath();
        ctx.moveTo(line.x1, line.y1);
        ctx.lineTo(line.x2, line.y2);
        ctx.strokeStyle = line.color;
        ctx.lineWidth = line.thickness;
        ctx.globalAlpha = 0.3 + Math.sin(Date.now() * 0.001) * 0.1;
        ctx.stroke();
      });
      ctx.globalAlpha = 1;

      // Rotate lines slowly
      lines.forEach(line => {
        const angle = Math.sin(Date.now() * 0.0005) * 0.01;
        ctx.save();
        ctx.translate(line.x1, line.y1);
        ctx.rotate(angle);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(line.x2 - line.x1, line.y2 - line.y1);
        ctx.strokeStyle = line.color;
        ctx.lineWidth = line.thickness;
        ctx.globalAlpha = 0.3;
        ctx.stroke();
        ctx.restore();
      });
      requestAnimationFrame(drawCanvas);
    }
    drawCanvas();

    // Server stats
    const onlineEl = document.getElementById('online-count');
    const peakEl = document.getElementById('peak-count');
    const wipeEl = document.getElementById('wipe-countdown');
    const mapEl = document.getElementById('map-name');
    const modeEl = document.getElementById('mode-name');
    const uptimeEl = document.getElementById('uptime-val');
    const connectBtn = document.getElementById('connect-btn');
    const newsEl = document.getElementById('news-text');
    const rulesEl = document.getElementById('rules-text');

    // Server closed — no live data
    const servers = [
      { closed: true }
    ];
    let serverIdx = 0;

    function updateStats() {
      const s = servers[serverIdx];
      if (s.closed) {
        onlineEl.textContent = '0';
        peakEl.textContent = '0';
        wipeEl.textContent = '—';
        mapEl.textContent = '—';
        modeEl.textContent = '—';
        uptimeEl.textContent = '—';
        return;
      }
      peakEl.textContent = s.peak;
      mapEl.textContent = s.map;
      modeEl.textContent = s.mode;

      // Countdown to wipe
      const wipeDate = new Date(s.wipe);
      const now = new Date();
      const diff = wipeDate - now;
      if (diff > 0) {
        const days = Math.floor(diff / 86400000);
        const hours = Math.floor((diff % 86400000) / 3600000);
        wipeEl.textContent = `${days} д ${hours} год`;
      } else {
        wipeEl.textContent = 'Сьогодні!';
      }

      // Uptime simulation
      const uptimeSec = Math.floor(Math.random() * 86400 + 3600);
      const days = Math.floor(uptimeSec / 86400);
      const hours = Math.floor((uptimeSec % 86400) / 3600);
      uptimeEl.textContent = days ? `${days} д ${hours} год` : `${hours} год`;

      serverIdx = (serverIdx + 1) % servers.length;
    }

    // Connect button
    connectBtn.addEventListener('click', () => {
      connectBtn.textContent = '✔ Онлайн';
      setTimeout(() => {
        connectBtn.textContent = 'Підключити сервер';
        updateStats();
      }, 1500);
    });

    // Init
    updateStats();
    setInterval(updateStats, 30000);

    // Project closed — no rotating news
    newsEl.textContent = 'Проєкт Unity Rust закрито. Сервер більше не запускається. Дякуємо всім, хто грав.';

    // Reduced motion check
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      document.querySelectorAll('.particle').forEach(p => p.remove());
    }
  