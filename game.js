import * as THREE from 'three';
import { PointerLockControls } from 'three/addons/controls/PointerLockControls.js';

// --- Global Variables ---
let camera, scene, renderer, controls;
let dirLight, hemiLight;
let prevTime = performance.now();
const velocity = new THREE.Vector3();
const direction = new THREE.Vector3();

// Input states
let moveForward = false;
let moveBackward = false;
let moveLeft = false;
let moveRight = false;
let interactPressed = false;

// Interaction / Game Logic
const raycaster = new THREE.Raycaster();
const centerVector = new THREE.Vector2(0, 0);
let interactables = [];
let currentTarget = null;
let currentInteractingNPC = null;
let interactionsCompleted = 0;
const maxInteractions = 4;

// UI Elements
const startScreen = document.getElementById('start-screen');
const crosshair = document.getElementById('crosshair');
const interactionPrompt = document.getElementById('interaction-prompt');
const dialogueOverlay = document.getElementById('dialogue-overlay');
const dialogueText = document.getElementById('dialogue-text');
const btnGood = document.getElementById('btn-good');
const btnBad = document.getElementById('btn-bad');
const endingScreen = document.getElementById('ending-screen');
const endingText = document.getElementById('ending-text');

// Dialogues Data
const dialogues = {
    1: {
        text: "Özür dilerim, trafikte kaldım. Bir daha olmayacak.",
        good: "Sorun yok, herkes geç kalabilir.",
        bad: "Maaşından kesiyorum."
    },
    2: {
        text: "Proje raporunu öğleden sonraya kadar zar zor yetiştirebileceğim, çok üzgünüm.",
        good: "Acele etme, kaliteli olsun yeter.",
        bad: "Kovulmak mı istiyorsun?"
    },
    3: {
        text: "Dünkü fazla mesai için ek ücret alacak mıyız?",
        good: "Tabii ki, emeğinizin karşılığını her zaman alacaksınız.",
        bad: "Sus ve çalışmaya devam et."
    },
    4: {
        text: "Çocuğum hasta olduğu için sadece bugünlük erken çıkabilir miyim?",
        good: "Elbette, ailene zaman ayırmalısın. Geçmiş olsun.",
        bad: "Burası kreş değil!"
    }
};


init();
animate();

function init() {
    scene = new THREE.Scene();
    scene.background = new THREE.Color(0xdfdfdf);
    scene.fog = new THREE.Fog(0xdfdfdf, 0, 40);

    camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 1000);
    camera.position.set(0, 1.7, 0);

    renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.setPixelRatio(window.devicePixelRatio);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    document.body.appendChild(renderer.domElement);

    controls = new PointerLockControls(camera, document.body);

    startScreen.addEventListener('click', () => {
        controls.lock();
    });

    controls.addEventListener('lock', () => {
        if (!dialogueOverlay.classList.contains('hidden') || !endingScreen.classList.contains('hidden')) {
            // Unlocking pointer via ESC should hide start screen logic,
            // but if we are in dialog, do we lock again? No, we shouldn't show start screen.
            startScreen.classList.add('hidden');
        } else {
            startScreen.classList.add('hidden');
        }
    });

    controls.addEventListener('unlock', () => {
        // Reset movement state so character doesn't freeze/teleport on re-lock
        moveForward = false;
        moveBackward = false;
        moveLeft = false;
        moveRight = false;
        velocity.set(0, 0, 0);
        prevTime = performance.now(); // Sync time to avoid huge delta spike on re-lock
        // Only show start screen if we are not locked in dialogue or ending
        if (dialogueOverlay.classList.contains('hidden') && endingScreen.classList.contains('hidden')) {
            startScreen.classList.remove('hidden');
        }
    });

    scene.add(controls.getObject());

    const onKeyDown = function (event) {
        switch (event.code) {
            case 'ArrowUp': case 'KeyW': moveForward = true; break;
            case 'ArrowLeft': case 'KeyA': moveLeft = true; break;
            case 'ArrowDown': case 'KeyS': moveBackward = true; break;
            case 'ArrowRight': case 'KeyD': moveRight = true; break;
            case 'KeyE':
                if (!interactPressed && currentTarget && dialogueOverlay.classList.contains('hidden')) {
                    interactPressed = true;
                    handleInteraction(currentTarget);
                }
                break;
        }
    };
    const onKeyUp = function (event) {
        switch (event.code) {
            case 'ArrowUp': case 'KeyW': moveForward = false; break;
            case 'ArrowLeft': case 'KeyA': moveLeft = false; break;
            case 'ArrowDown': case 'KeyS': moveBackward = false; break;
            case 'ArrowRight': case 'KeyD': moveRight = false; break;
            case 'KeyE': interactPressed = false; break;
        }
    };

    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('keyup', onKeyUp);

    // Setup UI Button listeners
    btnGood.addEventListener('click', () => {
        if (currentInteractingNPC) {
            completeInteraction(currentInteractingNPC);
        }
        dialogueOverlay.classList.add('hidden');
        setTimeout(() => controls.lock(), 100); // Return focus to game slightly delayed
    });

    btnBad.addEventListener('click', () => {
        // Cannot click, glitch effect
        const originalBg = btnBad.style.backgroundColor;
        btnBad.style.transform = "translateX(5px)";
        btnBad.style.backgroundColor = "#ff0000";
        setTimeout(() => {
            btnBad.style.transform = "translateX(-5px)";
        }, 50);
        setTimeout(() => {
            btnBad.style.transform = "translateX(0)";
            btnBad.style.backgroundColor = originalBg;
        }, 100);
    });

    // Lighting
    hemiLight = new THREE.HemisphereLight(0xffffff, 0x444444, 0.6);
    hemiLight.position.set(0, 20, 0);
    scene.add(hemiLight);

    dirLight = new THREE.DirectionalLight(0xffffff, 0.5);
    dirLight.position.set(-10, 20, 10);
    dirLight.castShadow = true;
    dirLight.shadow.camera.top = 20;
    dirLight.shadow.camera.bottom = -20;
    dirLight.shadow.camera.left = -20;
    dirLight.shadow.camera.right = 20;
    scene.add(dirLight);

    buildEnvironment();
    window.addEventListener('resize', onWindowResize);
}

function buildEnvironment() {
    const wallMat = new THREE.MeshStandardMaterial({ color: 0xeeeeee, roughness: 0.9 });
    const floorMat = new THREE.MeshStandardMaterial({ color: 0x444444, roughness: 0.8 });
    const woodMat = new THREE.MeshStandardMaterial({ color: 0x8b5a2b, roughness: 0.7 });

    const floor = new THREE.Mesh(new THREE.PlaneGeometry(30, 30), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);

    const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(30, 30), wallMat);
    ceiling.position.y = 4;
    ceiling.rotation.x = Math.PI / 2;
    scene.add(ceiling);

    const w1 = new THREE.Mesh(new THREE.BoxGeometry(30, 4, 1), wallMat); w1.position.set(0, 2, -15); w1.receiveShadow = true; scene.add(w1);
    const w2 = new THREE.Mesh(new THREE.BoxGeometry(30, 4, 1), wallMat); w2.position.set(0, 2, 15); w2.receiveShadow = true; scene.add(w2);
    const w3 = new THREE.Mesh(new THREE.BoxGeometry(1, 4, 30), wallMat); w3.position.set(-15, 2, 0); w3.receiveShadow = true; scene.add(w3);
    const w4 = new THREE.Mesh(new THREE.BoxGeometry(1, 4, 30), wallMat); w4.position.set(15, 2, 0); w4.receiveShadow = true; scene.add(w4);

    const managerDesk = new THREE.Mesh(new THREE.BoxGeometry(3, 1, 1.5), woodMat);
    managerDesk.position.set(0, 0.5, 4);
    managerDesk.castShadow = true; managerDesk.receiveShadow = true;
    scene.add(managerDesk);

    const pcMat = new THREE.MeshStandardMaterial({ color: 0x222222, emissive: 0x111111 });
    const pc = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.6, 0.1), pcMat);
    pc.position.set(0, 1.3, 3.8);
    pc.userData = { type: 'managerPC', interactable: true };
    interactables.push(pc);
    scene.add(pc);

    controls.getObject().position.set(0, 1.7, 6);

    createEmployee(-5, -5, "Ali", 1);
    createEmployee(5, -5, "Ayşe", 2);
    createEmployee(-5, -10, "Mehmet", 3);
    createEmployee(5, -10, "Zeynep", 4);
}

function createEmployee(x, z, name, id) {
    const woodMat = new THREE.MeshStandardMaterial({ color: 0xc19a6b, roughness: 0.8 });
    const desk = new THREE.Mesh(new THREE.BoxGeometry(2, 1, 1.5), woodMat);
    desk.position.set(x, 0.5, z); desk.castShadow = true; desk.receiveShadow = true; scene.add(desk);

    // Give NPC a unique material so we can change its color individually
    const npcMat = new THREE.MeshStandardMaterial({ color: 0x4287f5, roughness: 0.3 });
    const npc = new THREE.Mesh(new THREE.BoxGeometry(0.8, 1.2, 0.8), npcMat);
    npc.position.set(x, 1.6, z - 0.2);
    npc.castShadow = true;

    npc.userData = { type: 'employee', name: name, id: id, interacted: false, interactable: true };
    scene.add(npc);
    interactables.push(npc);
}

function handleInteraction(object) {
    if (object.userData.type === 'managerPC') {
        if (interactionsCompleted >= maxInteractions) {
            triggerEnding();
        } else {
            // Little feedback
            interactionPrompt.innerText = `Önce herkesle (${interactionsCompleted}/${maxInteractions}) konuşmalısınız.`;
            setTimeout(() => { interactionPrompt.classList.add('hidden'); }, 2000);
        }
        return;
    }

    if (object.userData.type === 'employee') {
        if (object.userData.interacted) {
            interactionPrompt.innerText = `Zaten konuştunuz.`;
            setTimeout(() => { interactionPrompt.classList.add('hidden'); }, 1000);
            return;
        }

        startDialogue(object);
    }
}

function startDialogue(npc) {
    currentInteractingNPC = npc;
    const dialogData = dialogues[npc.userData.id];
    dialogueText.innerText = `${npc.userData.name}: "${dialogData.text}"`;
    btnGood.innerText = dialogData.good;
    btnBad.innerText = dialogData.bad;

    controls.unlock();
    dialogueOverlay.classList.remove('hidden');
    clearInteractionRaycasterUI();
}

function completeInteraction(npc) {
    npc.userData.interacted = true;
    // Visually show they are broken/depressed (turn darker, shrink slightly)
    npc.material.color.setHex(0x222233);
    npc.scale.set(1, 0.8, 1);
    npc.position.y -= 0.12;

    interactionsCompleted++;
    currentInteractingNPC = null;
    degradeEnvironment();
}

function degradeEnvironment() {
    const progress = interactionsCompleted / maxInteractions;

    dirLight.intensity = 0.5 - (progress * 0.45); // Darker
    dirLight.color.lerpColors(new THREE.Color(0xffffff), new THREE.Color(0xffaaaa), progress); // Turn light evil
    hemiLight.intensity = 0.6 - (progress * 0.5); // Very dark ambient

    const startFogColor = new THREE.Color(0xdfdfdf);
    const targetFogColor = new THREE.Color(0x1a0a0a); // Deep bloody dark
    const newColor = new THREE.Color().lerpColors(startFogColor, targetFogColor, progress);

    scene.fog.color.copy(newColor);
    scene.background.copy(newColor);

    scene.fog.near = Math.max(0, 10 - progress * 10);
    scene.fog.far = Math.max(8, 40 - progress * 32); // Fog closes in drastically
}

function triggerEnding() {
    controls.unlock();
    endingScreen.classList.remove('hidden');
    // Start fade after a second
    setTimeout(() => {
        endingText.style.opacity = 1;
        // Optionally play chair falling sound here
        tryPlayChairFallSound();
    }, 1000);
}

function tryPlayChairFallSound() {
    // Generate a simple harsh bump/fall noise using Web Audio API so we don't need external assets immediately
    const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    const osc = audioCtx.createOscillator();
    const gainNode = audioCtx.createGain();

    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(150, audioCtx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(10, audioCtx.currentTime + 0.3);

    gainNode.gain.setValueAtTime(1, audioCtx.currentTime);
    gainNode.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + 0.3);

    osc.connect(gainNode);
    gainNode.connect(audioCtx.destination);

    osc.start();
    osc.stop(audioCtx.currentTime + 0.3);
}

function clearInteractionRaycasterUI() {
    if (currentTarget !== null) {
        currentTarget = null;
        crosshair.classList.remove('active');
        interactionPrompt.classList.add('hidden');
    }
}

function onWindowResize() {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
}

function animate() {
    requestAnimationFrame(animate);

    const time = performance.now();

    if (controls.isLocked === true) {
        const delta = (time - prevTime) / 1000;

        velocity.x -= velocity.x * 10.0 * delta;
        velocity.z -= velocity.z * 10.0 * delta;

        direction.z = Number(moveForward) - Number(moveBackward);
        direction.x = Number(moveRight) - Number(moveLeft);
        direction.normalize();

        const speed = 40.0;
        if (moveForward || moveBackward) velocity.z -= direction.z * speed * delta;
        if (moveLeft || moveRight) velocity.x -= direction.x * speed * delta;

        controls.moveRight(-velocity.x * delta);
        controls.moveForward(-velocity.z * delta);

        const pos = controls.getObject().position;
        if (pos.x < -14) pos.x = -14;
        if (pos.x > 14) pos.x = 14;
        if (pos.z < -14) pos.z = -14;
        if (pos.z > 14) pos.z = 14;

        raycaster.setFromCamera(centerVector, camera);
        const intersects = raycaster.intersectObjects(interactables);

        if (intersects.length > 0 && intersects[0].distance < 4) {
            if (currentTarget !== intersects[0].object) {
                currentTarget = intersects[0].object;
                crosshair.classList.add('active');
                interactionPrompt.classList.remove('hidden');

                if (currentTarget.userData.type === 'employee') {
                    if (currentTarget.userData.interacted) {
                        interactionPrompt.innerText = `[${currentTarget.userData.name} sessizce ağlıyor]`;
                    } else {
                        interactionPrompt.innerText = `[E] ${currentTarget.userData.name} ile konuş`;
                    }
                } else if (currentTarget.userData.type === 'managerPC') {
                    interactionPrompt.innerText = `[E] Bilgisayarı kullan`;
                }
            }
        } else {
            clearInteractionRaycasterUI();
        }
    } else {
        // Even when not locked, keep prevTime synced to avoid a massive delta spike
        // the moment controls become locked again.
        prevTime = time;
    }

    renderer.render(scene, camera);
}
