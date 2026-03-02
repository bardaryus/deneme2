const fs = require('fs');

const oldHtml = fs.readFileSync('index.html', 'utf8');
const topPart = oldHtml.split('<script type="module">')[0];

const newScript = `<script type="module">
        import * as THREE from 'three';
        import { PointerLockControls } from 'three/addons/controls/PointerLockControls.js';

        const texLoader = new THREE.TextureLoader();
        const woodTex = texLoader.load('desk_wood.png');
        woodTex.wrapS = THREE.RepeatWrapping; woodTex.wrapT = THREE.RepeatWrapping;
        const screenTex = texLoader.load('pc_screen.png');

        // ==========================================
        // AUDIO MANAGER
        // ==========================================
        class AudioManager {
            constructor() {
                this.ctx = new (window.AudioContext || window.webkitAudioContext)();
                this.masterGain = this.ctx.createGain();
                this.masterGain.connect(this.ctx.destination);
                this.ambientOscillators = [];
                this.isStepping = false;
                this.lastStepTime = 0;
            }

            init() {
                if (this.ctx.state === 'suspended') this.ctx.resume();
            }

            startAmbient() {
                const freqs = [50, 55, 60, 120]; 
                freqs.forEach(f => {
                    const osc = this.ctx.createOscillator();
                    const gain = this.ctx.createGain();
                    osc.type = 'sine';
                    osc.frequency.value = f;
                    gain.gain.value = 0.02; 
                    osc.connect(gain);
                    gain.connect(this.masterGain);
                    osc.start();
                    this.ambientOscillators.push({ osc, gain });
                });
            }

            updateAmbient(toxicity) {
                this.ambientOscillators.forEach((node, i) => {
                    if (i === 1) node.osc.frequency.setTargetAtTime(55 + (toxicity * 15), this.ctx.currentTime, 2); 
                    node.gain.gain.setTargetAtTime(0.02 + (toxicity * 0.05), this.ctx.currentTime, 2);
                });
            }

            playFootstep() {
                const now = this.ctx.currentTime;
                if (now - this.lastStepTime < 0.4) return;
                this.lastStepTime = now;

                const bufferSize = this.ctx.sampleRate * 0.1; 
                const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
                const data = buffer.getChannelData(0);
                for (let i = 0; i < bufferSize; i++) {
                    data[i] = Math.random() * 2 - 1;
                }

                const noiseSource = this.ctx.createBufferSource();
                noiseSource.buffer = buffer;

                const filter = this.ctx.createBiquadFilter();
                filter.type = 'lowpass';
                filter.frequency.value = 400;

                const gain = this.ctx.createGain();
                gain.gain.setValueAtTime(0.3, now);
                gain.gain.exponentialRampToValueAtTime(0.01, now + 0.1);

                noiseSource.connect(filter);
                filter.connect(gain);
                gain.connect(this.masterGain);

                noiseSource.start(now);
            }

            playErrorBeep() {
                const now = this.ctx.currentTime;
                const osc = this.ctx.createOscillator();
                const gain = this.ctx.createGain();
                osc.type = 'sawtooth';
                osc.frequency.setValueAtTime(150, now);
                osc.frequency.linearRampToValueAtTime(80, now + 0.1);
                gain.gain.setValueAtTime(0.3, now);
                gain.gain.linearRampToValueAtTime(0.01, now + 0.1);
                osc.connect(gain);
                gain.connect(this.masterGain);
                osc.start(now);
                osc.stop(now + 0.1);
            }

            playChairFall() {
                const now = this.ctx.currentTime;
                const osc = this.ctx.createOscillator();
                const gain = this.ctx.createGain();

                osc.type = 'square';
                osc.frequency.setValueAtTime(100, now);
                osc.frequency.exponentialRampToValueAtTime(10, now + 0.5);

                gain.gain.setValueAtTime(1, now);
                gain.gain.exponentialRampToValueAtTime(0.01, now + 0.5);

                osc.connect(gain);
                gain.connect(this.masterGain);

                osc.start(now);
                osc.stop(now + 0.5);
            }
        }
        const audioManager = new AudioManager();

        // ==========================================
        // GAME STATE
        // ==========================================
        let camera, scene, renderer, controls;
        let prevTime = performance.now();
        const velocity = new THREE.Vector3();
        const direction = new THREE.Vector3();

        let moveF = false, moveB = false, moveL = false, moveR = false;
        let isPaused = false;
        let inMenu = true;

        const raycaster = new THREE.Raycaster();
        const centerV = new THREE.Vector2(0, 0);
        let interactables = [];
        let currentTarget = null;
        const colliders = [];
        const updatables = [];
        const clockHands = [];

        let currentTaskIndex = 0;
        let environmentalToxicity = 0;
        let ambientLights = [];

        const tasks = [
            { id: 'start', desc: "Odandan çık ve ofise göz at.", type: 'location', target: 'door_main' },
            { id: 'coffee', desc: "Mutfaktaki otomatı kullan.", type: 'interact', target: 'vending_machine', dialogue: { speaker: "İçecek Otomatı", text: "Makine bozuk. Parayı yuttu.", good: "Umrumda değil, yeni kahve alacağım.", bad: "Tekme At" } },
            { id: 'talk_ali', desc: "Açık ofiste çalışan Ali'den raporu iste.", type: 'interact', target: 'npc_ali', dialogue: { speaker: "Ali", text: "Raporu bitiremedim, dün gece hastanedeydim.", good: "Geçmiş olsun, yarın halledersin.", bad: "Bahaneler ilgilendirmiyor, bugün bitecek." } },
            { id: 'talk_ayse', desc: "Toplantı odasında Ayşe'yi bul.", type: 'interact', target: 'npc_ayse', dialogue: { speaker: "Ayşe", text: "Proje bütçesi tükendi. İlerleyemiyoruz.", good: "Sorun değil, ben çözerim.", bad: "Sizi bunun için mi işe aldım!" } },
            { id: 'finish', desc: "Mesai bitti. Odan daki bilgisayarına dön ve sistemi kapat.", type: 'interact', target: 'manager_pc', dialogue: null }
        ];

        // UI DOM
        const uiMainMenu = document.getElementById('main-menu');
        const uiPauseMenu = document.getElementById('pause-menu');
        const uiHud = document.getElementById('hud-container');
        const uiCrosshair = document.getElementById('crosshair');
        const uiPrompt = document.getElementById('interaction-prompt');
        const uiDialogue = document.getElementById('dialogue-overlay');
        const uiobjText = document.getElementById('objective-text');

        document.getElementById('btn-start').addEventListener('click', startGame);
        document.getElementById('btn-resume').addEventListener('click', resumeGame);
        document.getElementById('btn-settings').addEventListener('click', () => alert("Ayarlar menüsü yapım aşamasında. Ses %100, Grafikler: Gerçekçi."));
        document.getElementById('btn-credits').addEventListener('click', () => alert("Yapımcı: Antigravity AI \\nOyun Motoru: Three.js\\nModeler: Low Poly Office"));

        initThree();
        animate();

        function initThree() {
            scene = new THREE.Scene();
            scene.background = new THREE.Color(0x111111);
            scene.fog = new THREE.Fog(0x111111, 2, 40);

            camera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.1, 1000);
            camera.position.set(0, 1.6, 0); // Start in Manager Office

            renderer = new THREE.WebGLRenderer({ antialias: true });
            renderer.setSize(window.innerWidth, window.innerHeight);
            renderer.setPixelRatio(window.devicePixelRatio);
            renderer.shadowMap.enabled = true;
            renderer.shadowMap.type = THREE.PCFSoftShadowMap;
            document.body.appendChild(renderer.domElement);

            controls = new PointerLockControls(camera, document.body);

            controls.addEventListener('lock', () => {
                isPaused = false;
                if (!inMenu && uiDialogue.classList.contains('hidden')) {
                    uiPauseMenu.classList.add('hidden');
                    uiCrosshair.classList.remove('hidden');
                }
            });

            controls.addEventListener('unlock', () => {
                if (!inMenu && uiDialogue.classList.contains('hidden') && document.getElementById('ending-screen').classList.contains('hidden')) {
                    isPaused = true;
                    uiPauseMenu.classList.remove('hidden');
                    uiCrosshair.classList.add('hidden');
                }
            });

            scene.add(controls.getObject());

            document.addEventListener('keydown', (e) => {
                if (inMenu || isPaused || !uiDialogue.classList.contains('hidden')) return;
                switch (e.code) {
                    case 'KeyW': moveF = true; break;
                    case 'KeyS': moveB = true; break;
                    case 'KeyA': moveL = true; break;
                    case 'KeyD': moveR = true; break;
                    case 'KeyE': TryInteract(); break;
                }
            });
            document.addEventListener('keyup', (e) => {
                switch (e.code) {
                    case 'KeyW': moveF = false; break;
                    case 'KeyS': moveB = false; break;
                    case 'KeyA': moveL = false; break;
                    case 'KeyD': moveR = false; break;
                }
            });

            const btnBad = document.getElementById('btn-bad');
            const btnGood = document.getElementById('btn-good');

            btnBad.addEventListener('click', () => {
                audioManager.playErrorBeep();
                btnBad.classList.add('glitch-active');
                setTimeout(() => btnBad.classList.remove('glitch-active'), 200);
            });

            btnGood.addEventListener('click', () => {
                completeCurrentTask();
            });

            buildArchitecture();
            buildLighting();
            buildProps();

            window.addEventListener('resize', () => {
                camera.aspect = window.innerWidth / window.innerHeight;
                camera.updateProjectionMatrix();
                renderer.setSize(window.innerWidth, window.innerHeight);
            });
        }

        // ==========================================
        // COLLISION & MAP BUILDING
        // ==========================================
        function addCollider(w, h, d, x, y, z) {
            const box = new THREE.Box3();
            box.setFromCenterAndSize(new THREE.Vector3(x, y, z), new THREE.Vector3(w, h, d));
            colliders.push(box);
        }

        function checkCollision(pos, radius) {
            const pBox = new THREE.Box3().setFromCenterAndSize(new THREE.Vector3(pos.x, 1, pos.z), new THREE.Vector3(radius*2, 2, radius*2));
            for(let i=0; i<colliders.length; i++) {
                if (pBox.intersectsBox(colliders[i])) return true;
            }
            return false;
        }

        function addWall(w, d, x, z, makeCollider = true, isGlass = false) {
            let mat;
            if (isGlass) {
                mat = new THREE.MeshStandardMaterial({ color: 0xaaaaaa, transparent: true, opacity: 0.2, roughness: 0.1, metalness: 0.8 });
            } else {
                mat = new THREE.MeshStandardMaterial({ color: 0xdddddd, roughness: 1.0 });
            }
            const wall = new THREE.Mesh(new THREE.BoxGeometry(w, 4, d), mat);
            wall.position.set(x, 2, z);
            wall.receiveShadow = true; 
            wall.castShadow = true;
            scene.add(wall);
            
            if (makeCollider) {
                addCollider(w, 4, d, x, 2, z);
            }
            return wall;
        }

        function createDoor(w, h, d, x, y, z, id, pivotX, pivotZ) {
            const doorGrp = new THREE.Group();
            doorGrp.position.set(pivotX, y, pivotZ);
            
            const door = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ color: 0x5c4033, roughness: 0.8 }));
            door.position.set(x - pivotX, 0, z - pivotZ);
            door.castShadow = true;
            doorGrp.add(door);
            
            door.userData = { id: id, isDoor: true, state: 'closed' };
            interactables.push(door);
            
            const colliderBox = new THREE.Box3();
            doorGrp.userData = { 
                doorMesh: door,
                updateCollider: function() {
                    colliderBox.setFromObject(door);
                }
            };
            doorGrp.userData.updateCollider();
            colliders.push(colliderBox);
            updatables.push(doorGrp); 
            
            scene.add(doorGrp);
            return doorGrp;
        }

        function createFluorescentPanel(x, z, swId) {
            const light = new THREE.PointLight(0xfff0dd, 0.8, 30);
            light.position.set(x, 3.5, z);
            light.castShadow = true;
            scene.add(light);
            
            const panel = new THREE.Mesh(new THREE.BoxGeometry(2, 0.1, 1), new THREE.MeshBasicMaterial({color: 0xffffff}));
            panel.position.set(x, 3.95, z);
            scene.add(panel);

            if (swId) {
                light.userData = { roomSwitch: swId };
                panel.userData = { roomSwitch: swId };
            } else {
                ambientLights.push(light); 
            }
        }

        function buildLighting() {
            const hemi = new THREE.HemisphereLight(0xffffff, 0x222222, 0.4);
            scene.add(hemi);
            ambientLights.push(hemi);

            for(let x of [-15, 0, 15]) {
                for(let z of [15, 25, 35]) {
                    createFluorescentPanel(x, z);
                }
            }

            createFluorescentPanel(0, -2.5, 'switch_manager');
            createFluorescentPanel(17.5, -2.5, 'switch_meeting1');
            createFluorescentPanel(-12.5, -2.5, 'switch_kitchen');
        }

        function buildArchitecture() {
            const floorGeo = new THREE.PlaneGeometry(80, 80);
            const floorMat = new THREE.MeshStandardMaterial({ color: 0x333333, roughness: 0.8 });
            const floor = new THREE.Mesh(floorGeo, floorMat);
            floor.rotation.x = -Math.PI / 2;
            floor.position.set(0, 0, 20); 
            floor.receiveShadow = true;
            scene.add(floor);
            
            const ceiling = new THREE.Mesh(floorGeo, new THREE.MeshStandardMaterial({ color: 0xeeeeee }));
            ceiling.position.set(0, 4, 20);
            ceiling.rotation.x = Math.PI / 2;
            scene.add(ceiling);

            // Exterior Walls
            addWall(80, 1, 0, -20); // Back
            addWall(80, 1, 0, 60);  // Front
            addWall(1, 80, -40, 20); // Left
            addWall(1, 80, 40, 20); // Right

            // Manager Office: x:-5 to 5, z:-10 to 5. 
            addWall(1, 15, -5, -2.5, true, true); 
            addWall(1, 15, 5, -2.5, true, true);  
            addWall(10, 1, 0, -10); 
            addWall(4, 1, -3, 5, true, true); 
            addWall(4, 1, 3, 5, true, true);  
            createDoor(2, 4, 0.2, 0, 2, 5, 'door_main', -1, 5);

            // Kitchen: x:-20 to -5, z:-10 to 5
            addWall(15, 1, -12.5, -10); 
            addWall(1, 15, -20, -2.5);  
            addWall(11, 1, -14.5, 5);   
            createDoor(4, 4, 0.2, -7, 2, 5, 'door_kitchen', -9, 5);

            // Meeting Room 1: x:10 to 25, z:-10 to 5
            addWall(15, 1, 17.5, -10); 
            addWall(1, 15, 25, -2.5);  
            addWall(1, 15, 10, -2.5);  
            addWall(11, 1, 19.5, 5);   
            createDoor(4, 4, 0.2, 12, 2, 5, 'door_meeting1', 10, 5);

            // Light Switches
            createLightSwitch(2, 2, 4.8, 'switch_manager');
            createLightSwitch(14, 2, 4.8, 'switch_meeting1');
            createLightSwitch(-8.5, 2, 4.8, 'switch_kitchen');
        }

        function createLightSwitch(x, y, z, id) {
            const switchGeo = new THREE.BoxGeometry(0.2, 0.4, 0.1);
            const switchMat = new THREE.MeshStandardMaterial({color:0xffffff});
            const lswitch = new THREE.Mesh(switchGeo, switchMat);
            lswitch.position.set(x, y, z);
            lswitch.userData = { id: id, isSwitch: true, state: true };
            interactables.push(lswitch);
            scene.add(lswitch);
        }

        function createDetailedDesk(x, z, isManager) {
            const grp = new THREE.Group();
            grp.position.set(x, 0, z);

            const wood = new THREE.MeshStandardMaterial({ map: woodTex, roughness: 0.3, color: isManager? 0x664422 : 0xffffff });
            const top = new THREE.Mesh(new THREE.BoxGeometry(3, 0.1, 1.5), wood);
            top.position.y = 1;
            top.castShadow = true;
            grp.add(top);

            const legMat = new THREE.MeshStandardMaterial({ color: 0x111111, metalness: 0.8, roughness: 0.2 });
            const legGeo = new THREE.BoxGeometry(0.1, 1, 0.1);
            [ [-1.4, -0.6], [1.4, -0.6], [-1.4, 0.6], [1.4, 0.6] ].forEach(pos => {
                const leg = new THREE.Mesh(legGeo, legMat);
                leg.position.set(pos[0], 0.5, pos[1]);
                leg.castShadow = true;
                grp.add(leg);
            });

            const pcMat = new THREE.MeshStandardMaterial({ color: 0x1a1a1a });
            const screenM = new THREE.MeshBasicMaterial({ map: screenTex });
            // Materials: +x, -x, +y, -y, +z (front display), -z (back)
            const mon = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.7, 0.05), [pcMat,pcMat,pcMat,pcMat,screenM,pcMat]);
            mon.position.set(0, 1.4, -0.4);
            grp.add(mon);
            
            const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.1, 0.3), pcMat);
            stand.position.set(0, 1.15, -0.4);
            grp.add(stand);

            const baseCase = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.8, 1), pcMat);
            baseCase.position.set(1.2, 0.4, 0); 
            grp.add(baseCase);
            
            const led = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.05), new THREE.MeshBasicMaterial({color: 0x00ff00}));
            led.position.set(1.2, 0.7, 0.51);
            grp.add(led);

            const kb = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.02, 0.3), pcMat);
            kb.position.set(0, 1.06, 0.2);
            grp.add(kb);

            const ms = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.03, 0.15), pcMat);
            ms.position.set(0.6, 1.065, 0.2);
            grp.add(ms);

            const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.12, 16), new THREE.MeshStandardMaterial({color: 0xffffff}));
            cup.position.set(-0.8, 1.11, 0.1);
            grp.add(cup);

            const chairGrp = new THREE.Group();
            const seat = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.1, 0.8), new THREE.MeshStandardMaterial({color: 0x222222}));
            seat.position.set(0, 0.6, 0.8);
            seat.castShadow = true;
            chairGrp.add(seat);
            
            const back = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.8, 0.1), new THREE.MeshStandardMaterial({color: 0x222222}));
            back.position.set(0, 1.05, 1.15);
            back.castShadow = true;
            chairGrp.add(back);
            
            const basePole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.6), legMat);
            basePole.position.set(0, 0.3, 0.8);
            chairGrp.add(basePole);

            grp.add(chairGrp);

            addCollider(3, 1, 1.5, x, 0.5, z);
            
            if(isManager) {
                mon.userData = { id: 'manager_pc' };
                interactables.push(mon);
            }
            
            scene.add(grp);
        }

        function createCharacter(x, z, rotY, color, id) {
            const charGrp = new THREE.Group();
            charGrp.position.set(x, 0, z);
            charGrp.rotation.y = rotY;

            const skinColor = 0xe0ac69;
            const skinMat = new THREE.MeshStandardMaterial({color: skinColor, roughness: 0.5});
            const shirtMat = new THREE.MeshStandardMaterial({color: color, roughness: 0.8});
            const pantsMat = new THREE.MeshStandardMaterial({color: 0x333333, roughness: 0.9});

            const head = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.4, 0.4), skinMat);
            head.position.set(0, 1.5, 0);
            charGrp.add(head);

            const torso = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.7, 0.3), shirtMat);
            torso.position.set(0, 0.95, 0);
            charGrp.add(torso);

            const armGeo = new THREE.BoxGeometry(0.15, 0.6, 0.15);
            const armL = new THREE.Mesh(armGeo, shirtMat);
            armL.position.set(-0.4, 1.0, 0.2);
            armL.rotation.x = -Math.PI / 4; 
            charGrp.add(armL);

            const armR = new THREE.Mesh(armGeo, shirtMat);
            armR.position.set(0.4, 1.0, 0.2);
            armR.rotation.x = -Math.PI / 4;
            charGrp.add(armR);

            // Legs Sitting
            const thighGeo = new THREE.BoxGeometry(0.25, 0.6, 0.25); 
            const legL = new THREE.Mesh(thighGeo, pantsMat);
            legL.position.set(-0.15, 0.65, 0.3);
            legL.rotation.x = Math.PI / 2; 
            charGrp.add(legL);
            
            const legR = new THREE.Mesh(thighGeo, pantsMat);
            legR.position.set(0.15, 0.65, 0.3);
            legR.rotation.x = Math.PI / 2;
            charGrp.add(legR);

            const calfGeo = new THREE.BoxGeometry(0.2, 0.6, 0.2); 
            const calfL = new THREE.Mesh(calfGeo, pantsMat);
            calfL.position.set(-0.15, 0.3, 0.5);
            charGrp.add(calfL);

            const calfR = new THREE.Mesh(calfGeo, pantsMat);
            calfR.position.set(0.15, 0.3, 0.5);
            charGrp.add(calfR);

            const hitbox = new THREE.Mesh(new THREE.BoxGeometry(1, 2, 1), new THREE.MeshBasicMaterial({visible:false}));
            hitbox.position.y = 1;
            if(id) {
                hitbox.userData = { id: id };
                interactables.push(hitbox);
            }
            charGrp.add(hitbox);

            scene.add(charGrp);
        }

        function buildProps() {
            // Wall Clock
            const clockGeo = new THREE.CylinderGeometry(0.8, 0.8, 0.1, 32);
            const clockMat = new THREE.MeshStandardMaterial({color: 0xeeeeee});
            const clock = new THREE.Mesh(clockGeo, clockMat);
            clock.rotation.x = Math.PI / 2;
            clock.position.set(0, 3, 5.1);  
            scene.add(clock);
            const hand = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.6, 0.12), new THREE.MeshBasicMaterial({color: 0x111}));
            hand.position.set(0, 3, 5.15);
            clockHands.push(hand);
            scene.add(hand);

            createDetailedDesk(0, -5, true);

            // Meeting Room 1 Table
            const table = new THREE.Mesh(new THREE.BoxGeometry(8, 0.1, 4), new THREE.MeshStandardMaterial({color: 0x4a3628}));
            table.position.set(17.5, 1, -2.5);
            scene.add(table);
            addCollider(8, 1, 4, 17.5, 0.5, -2.5);

            const tv = new THREE.Mesh(new THREE.BoxGeometry(4, 2.5, 0.2), new THREE.MeshStandardMaterial({color: 0x111}));
            tv.position.set(17.5, 2.5, -9.8);
            scene.add(tv);

            const vm = new THREE.Mesh(new THREE.BoxGeometry(2, 3, 1.5), new THREE.MeshStandardMaterial({color: 0xaa2222}));
            vm.position.set(-15, 1.5, -9);
            vm.userData = { id: 'vending_machine' };
            interactables.push(vm);
            scene.add(vm);
            addCollider(2, 3, 1.5, -15, 1.5, -9);

            for(let c of [-15, 0, 15]) {
                for(let r of [15, 25, 35]) {
                    createDetailedDesk(c, r, false);
                    const id = (c === -15 && r === 25) ? 'npc_ali' : null;
                    createCharacter(c, r + 0.8, Math.PI, 0x4287f5, id);
                }
            }

            createCharacter(17.5, -0.5, Math.PI, 0xf54287, 'npc_ayse'); 
        }

        // ==========================================
        // GAME LOGIC
        // ==========================================
        function startGame() {
            audioManager.init();
            audioManager.startAmbient();
            uiMainMenu.classList.add('hidden');
            uiHud.classList.remove('hidden');
            uiCrosshair.classList.remove('hidden');
            inMenu = false;
            updateHUD();
            setTimeout(() => { controls.lock(); }, 100);
        }

        function resumeGame() {
            uiPauseMenu.classList.add('hidden');
            uiCrosshair.classList.remove('hidden');
            setTimeout(() => { controls.lock(); }, 100);
        }

        function updateHUD() {
            if (currentTaskIndex < tasks.length) {
                uiobjText.innerText = tasks[currentTaskIndex].desc;
            } else {
                uiHud.classList.add('hidden');
            }
        }

        function TryInteract() {
            if (!currentTarget) return;

            if (currentTarget.userData.isDoor) {
                currentTarget.userData.state = currentTarget.userData.state === 'closed' ? 'open' : 'closed';
                return;
            }
            
            if (currentTarget.userData.isSwitch) {
                currentTarget.userData.state = !currentTarget.userData.state;
                const targetLights = scene.children.filter(c => c.userData && c.userData.roomSwitch === currentTarget.userData.id);
                for(let l of targetLights) l.visible = currentTarget.userData.state;
                return;
            }

            const task = tasks[currentTaskIndex];
            if (!task) return;

            if (currentTarget.userData.id === task.target) {
                if (task.type === 'interact') {
                    if (task.dialogue) {
                        openDialogue(task.dialogue);
                    } else if (task.id === 'finish') {
                        triggerEnding();
                    }
                }
            }
        }

        function openDialogue(dialogue) {
            controls.unlock();
            uiDialogue.classList.remove('hidden');
            uiCrosshair.classList.add('hidden');

            document.getElementById('dialogue-speaker').innerText = dialogue.speaker;
            document.getElementById('dialogue-text').innerText = dialogue.text;
            document.getElementById('btn-good').innerText = dialogue.good;
            document.getElementById('btn-bad').innerText = dialogue.bad;
        }

        function completeCurrentTask() {
            uiDialogue.classList.add('hidden');

            environmentalToxicity += 0.25;
            audioManager.updateAmbient(environmentalToxicity);

            ambientLights.forEach(light => {
                if (light.isPointLight) {
                    light.intensity = 0.8 - (environmentalToxicity * 0.5);
                    light.color.setHex(0xffaaaa);
                } else if (light.isHemisphereLight) {
                    light.intensity = 0.4 - (environmentalToxicity * 0.3);
                }
            });

            scene.fog.near = Math.max(0, 2 - environmentalToxicity * 2);
            scene.fog.far = Math.max(5, 40 - environmentalToxicity * 30);
            scene.fog.color.lerpHSL(new THREE.Color(0x330000), environmentalToxicity);
            scene.background.lerpHSL(new THREE.Color(0x110000), environmentalToxicity);

            currentTaskIndex++;
            updateHUD();
            setTimeout(() => { controls.lock(); }, 100);
        }

        function triggerEnding() {
            controls.unlock();
            uiHud.classList.add('hidden');
            uiPrompt.classList.add('hidden');
            uiCrosshair.classList.add('hidden');
            document.getElementById('ending-screen').classList.remove('hidden');

            setTimeout(() => {
                document.getElementById('ending-text').style.opacity = 1;
                audioManager.playChairFall();
            }, 1000);
        }

        // ==========================================
        // RENDER LOOP
        // ==========================================
        function animate() {
            requestAnimationFrame(animate);

            if (!inMenu && !isPaused && controls.isLocked) {
                const time = performance.now();
                const delta = (time - prevTime) / 1000;

                for(let h of clockHands) h.rotation.z = -time * 0.001;

                for(let i=0; i<updatables.length; i++) {
                    const grp = updatables[i];
                    if (grp.userData && grp.userData.doorMesh) {
                        const state = grp.userData.doorMesh.userData.state;
                        const targetRot = state === 'open' ? Math.PI/2 : 0;
                        grp.rotation.y += (targetRot - grp.rotation.y) * 5 * delta;
                        grp.userData.updateCollider();
                    }
                }

                velocity.x -= velocity.x * 10.0 * delta;
                velocity.z -= velocity.z * 10.0 * delta;

                direction.z = Number(moveF) - Number(moveB);
                direction.x = Number(moveR) - Number(moveL);
                direction.normalize();

                const speed = 40.0;
                if (moveF || moveB) velocity.z -= direction.z * speed * delta;
                if (moveL || moveR) velocity.x -= direction.x * speed * delta;

                const curPos = controls.getObject().position;

                let nextX = curPos.x - velocity.x * delta;
                if (!checkCollision(new THREE.Vector3(nextX, curPos.y, curPos.z), 0.5)) {
                    controls.moveRight(-velocity.x * delta);
                } else {
                    velocity.x = 0;
                }

                let nextZ = curPos.z - velocity.z * delta;
                if (!checkCollision(new THREE.Vector3(curPos.x, curPos.y, nextZ), 0.5)) {
                    controls.moveForward(-velocity.z * delta);
                } else {
                    velocity.z = 0;
                }

                if (Math.abs(velocity.x) > 1 || Math.abs(velocity.z) > 1) {
                    audioManager.playFootstep();
                }

                if (curPos.x < -38) curPos.x = -38;
                if (curPos.x > 38) curPos.x = 38;
                if (curPos.z < -18) curPos.z = -18;
                if (curPos.z > 58) curPos.z = 58;

                raycaster.setFromCamera(centerV, camera);
                const intersects = raycaster.intersectObjects(interactables);

                if (intersects.length > 0 && intersects[0].distance < 4) {
                    if (currentTarget !== intersects[0].object) {
                        currentTarget = intersects[0].object;
                        uiPrompt.classList.remove('hidden');
                        uiCrosshair.classList.add('active');

                        if (tasks[currentTaskIndex] && tasks[currentTaskIndex].type === 'location' && currentTarget.userData.id === tasks[currentTaskIndex].target) {
                            completeCurrentTask(); 
                        }
                    }
                } else {
                    currentTarget = null;
                    uiPrompt.classList.add('hidden');
                    uiCrosshair.classList.remove('active');
                }

                prevTime = time;
            } else {
                prevTime = performance.now();
            }

            renderer.render(scene, camera);
        }
    </script>
</body>
</html>`;

fs.writeFileSync('index.html', topPart + newScript);
console.log('Done replacing script');
