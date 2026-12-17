/* =========================================
   TravelMate - Main Application
   ========================================= */

// -----------------------------------------
// 1. HTML ELEMENTS
// -----------------------------------------

const startButton = document.querySelector(".start-button");
const pauseButton = document.getElementById("pauseButton");

const speedDisplay = document.getElementById("speedValue");
const activityMode = document.getElementById("activityMode");
const activityStatus = document.getElementById("activityStatus");

const paceDisplay = document.getElementById("paceDisplay");
const paceStat = document.getElementById("paceStat");
const paceStatLabel = document.getElementById("paceStatLabel");

const distanceDisplay =
    document.querySelector(".stat:nth-child(1) strong");

const durationDisplay =
    document.querySelector(".stat:nth-child(2) strong");

const averageSpeedDisplay =
    document.querySelector(".stat:nth-child(3) strong");

const maxSpeedDisplay =
    document.querySelector(".stat:nth-child(5) strong");


// -----------------------------------------
// 2. JOURNEY VARIABLES
// -----------------------------------------

let journeyActive = false;
let journeyPaused = false;

let startTime = 0;
let pauseStartTime = 0;
let totalPausedTime = 0;

let timerInterval = null;
let gpsWatchId = null;

let totalDistance = 0;
let maxSpeed = 0;
let currentSpeed = 0;
let totalMovingTime = 0;

let lastPosition = null;
let lastValidPositionTime = null;

let journeyStartDate = null;


// -----------------------------------------
// 3. JOURNEY HISTORY
// -----------------------------------------

let journeyHistory =
    JSON.parse(localStorage.getItem("travelMateHistory")) || [];

function saveJourneyHistory() {

    localStorage.setItem(
        "travelMateHistory",
        JSON.stringify(journeyHistory)
    );
}


function displayJourneyHistory() {

    const historyContainer =
        document.getElementById("journeyHistory");

    if (journeyHistory.length === 0) {

        historyContainer.innerHTML = `
            <p class="empty-history">
                No journeys recorded yet.
            </p>
        `;

        return;
    }

    historyContainer.innerHTML = journeyHistory.map(
        (journey, index) => `

            <div class="history-entry">

                <h3>${journey.activity}</h3>

                <p>${journey.date}</p>

                <p>Distance: ${journey.distance}</p>

                <p>Duration: ${journey.duration}</p>

                <p>Average Speed: ${journey.averageSpeed}</p>

                <p>Maximum Speed: ${journey.maxSpeed}</p>

                <button onclick="deleteJourney(${index})">
                    DELETE JOURNEY
                </button>

            </div>

        `
    ).join("");
}


// Delete one journey

function deleteJourney(index) {

    if (!confirm("Delete this journey?")) {
        return;
    }

    journeyHistory.splice(index, 1);

    saveJourneyHistory();

    displayJourneyHistory();
}


// Clear all journey history

function clearAllHistory() {

    const confirmClear = confirm(
        "Are you sure you want to delete all journey history?"
    );

    if (!confirmClear) {
        return;
    }

    journeyHistory.length = 0;

    localStorage.removeItem("travelMateHistory");

    displayJourneyHistory();

    alert("All journey history has been cleared.");
}


const clearAllHistoryButton =
    document.getElementById("clearAllHistoryButton");

if (clearAllHistoryButton) {

    clearAllHistoryButton.addEventListener(
        "click",
        clearAllHistory
    );
}


// -----------------------------------------
// 4. MAP INITIALISATION
// -----------------------------------------

let map = null;
let userMarker = null;
let accuracyCircle = null;

if (typeof L !== "undefined") {

    map = L.map("map").setView(
        [1.3521, 103.8198],
        13
    );

    L.tileLayer(
        "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
        {
            attribution:
                '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
        }
    ).addTo(map);
}


// -----------------------------------------
// 5. GPS TRACKING
// -----------------------------------------

function startGPSTracking() {

    if (!navigator.geolocation) {

        alert("GPS is not supported by this device.");

        return;
    }

    gpsWatchId = navigator.geolocation.watchPosition(

        function(position) {

            const latitude = position.coords.latitude;
            const longitude = position.coords.longitude;

            const accuracy = position.coords.accuracy;

            const currentPosition = [
                latitude,
                longitude
            ];

            // Update map

            if (map) {

                if (!userMarker) {

                    userMarker = L.marker(currentPosition)
                        .addTo(map);

                    accuracyCircle = L.circle(
                        currentPosition,
                        {
                            radius: accuracy
                        }
                    ).addTo(map);

                    map.setView(currentPosition, 16);

                } else {

                    userMarker.setLatLng(currentPosition);

                    accuracyCircle.setLatLng(currentPosition);

                    accuracyCircle.setRadius(accuracy);
                }
            }

            // Only calculate journey data
            // when journey is active and not paused

            if (!journeyActive || journeyPaused) {
                return;
            }

            // Reject inaccurate GPS readings
            // for distance and speed calculations

            if (accuracy > 30) {
                return;
            }

            const now = Date.now();

            if (lastPosition !== null) {

                const distance = calculateDistance(
                    lastPosition.latitude,
                    lastPosition.longitude,
                    latitude,
                    longitude
                );

                const timeDifference =
                    (now - lastValidPositionTime) / 1000;

                if (
                    distance > 0.003 &&
                    distance < 0.2 &&
                    timeDifference > 0
                ) {

                    totalDistance += distance;

                    totalMovingTime += timeDifference;

                    let calculatedSpeed =
                        (distance / timeDifference) * 3600;

                    currentSpeed = calculatedSpeed;

                    if (currentSpeed > maxSpeed) {
                        maxSpeed = currentSpeed;
                    }
                }
            }

            lastPosition = {
                latitude: latitude,
                longitude: longitude
            };

            lastValidPositionTime = now;

            updateJourneyDisplay();

        },

        function(error) {

            console.log(
                "GPS Error:",
                error.message
            );

        },

        {
            enableHighAccuracy: true,
            maximumAge: 1000,
            timeout: 15000
        }
    );
}


// Stop GPS tracking

function stopGPSTracking() {

    if (gpsWatchId !== null) {

        navigator.geolocation.clearWatch(gpsWatchId);

        gpsWatchId = null;
    }
}


// -----------------------------------------
// 6. DISTANCE CALCULATION
// -----------------------------------------

function calculateDistance(
    lat1,
    lon1,
    lat2,
    lon2
) {

    const earthRadius = 6371;

    const differenceLatitude =
        (lat2 - lat1) * Math.PI / 180;

    const differenceLongitude =
        (lon2 - lon1) * Math.PI / 180;

    const a =
        Math.sin(differenceLatitude / 2) *
        Math.sin(differenceLatitude / 2) +

        Math.cos(lat1 * Math.PI / 180) *
        Math.cos(lat2 * Math.PI / 180) *

        Math.sin(differenceLongitude / 2) *
        Math.sin(differenceLongitude / 2);

    const c =
        2 * Math.atan2(
            Math.sqrt(a),
            Math.sqrt(1 - a)
        );

    return earthRadius * c;
}


// -----------------------------------------
// 7. TIMER
// -----------------------------------------

function formatTime(seconds) {

    const hours = Math.floor(seconds / 3600);

    const minutes =
        Math.floor((seconds % 3600) / 60);

    const remainingSeconds =
        Math.floor(seconds % 60);

    return (
        String(hours).padStart(2, "0") + ":" +
        String(minutes).padStart(2, "0") + ":" +
        String(remainingSeconds).padStart(2, "0")
    );
}


function updateTimer() {

    if (!journeyActive || journeyPaused) {
        return;
    }

    const elapsed =
        Math.floor(
            (Date.now() - startTime - totalPausedTime) / 1000
        );

    durationDisplay.textContent =
        formatTime(elapsed);
}


function startTimer() {

    timerInterval = setInterval(
        updateTimer,
        1000
    );
}

function stopTimer() {

    clearInterval(timerInterval);

    timerInterval = null;
}


function getJourneyDuration() {

    if (journeyPaused) {

        return Math.floor(
            (pauseStartTime - startTime - totalPausedTime) / 1000
        );
    }

    return Math.floor(
        (Date.now() - startTime - totalPausedTime) / 1000
    );
}


// -----------------------------------------
// 8. JOURNEY DISPLAY
// -----------------------------------------

function updateJourneyDisplay() {

    const duration = getJourneyDuration();

    const distance = totalDistance;

    const averageSpeed =
        totalMovingTime > 0
            ? (distance / totalMovingTime) * 3600
            : 0;

    distanceDisplay.textContent =
        distance.toFixed(2) + " km";

    averageSpeedDisplay.textContent =
        averageSpeed.toFixed(1) + " km/h";

    maxSpeedDisplay.textContent =
        maxSpeed.toFixed(1) + " km/h";

    speedDisplay.textContent =
        currentSpeed.toFixed(1);

    updatePace();
}


// -----------------------------------------
// 9. PACE CALCULATION
// -----------------------------------------

function updatePace() {

    const mode = activityMode.value;

    if (
        mode === "walking" ||
        mode === "jogging"
    ) {

        if (currentSpeed > 0 && currentSpeed < 30) {

            const pace = 60 / currentSpeed;

            const minutes = Math.floor(pace);

            const seconds =
                Math.round((pace - minutes) * 60);

            const paceText =
                minutes + ":" +
                String(seconds).padStart(2, "0") +
                " min/km";

            paceDisplay.textContent =
                "PACE: " + paceText;

            paceStat.textContent = paceText;

        } else {

            paceDisplay.textContent =
                "PACE: -- min/km";

            paceStat.textContent =
                "-- min/km";
        }

        paceDisplay.style.display = "block";
        paceStatLabel.textContent = "Pace";

    } else {

        paceDisplay.style.display = "none";

        paceStatLabel.textContent = "Speed";

        paceStat.textContent =
            currentSpeed.toFixed(1) + " km/h";
    }
}


// -----------------------------------------
// 10. ACTIVITY MODE
// -----------------------------------------

function updateActivityMode() {

    const mode = activityMode.value;

    activityStatus.textContent =
        mode.toUpperCase() + " MODE";

    updatePace();
}


activityMode.addEventListener(
    "change",
    updateActivityMode
);


// -----------------------------------------
// 11. START JOURNEY
// -----------------------------------------

startButton.addEventListener(
    "click",
    function() {

        if (!journeyActive) {

            journeyActive = true;
            journeyPaused = false;

            totalDistance = 0;
            maxSpeed = 0;
            currentSpeed = 0;
            totalMovingTime = 0;

            lastPosition = null;
            lastValidPositionTime = null;

            totalPausedTime = 0;
            startTime = Date.now();

            journeyStartDate = new Date();

            durationDisplay.textContent = "00:00:00";

            distanceDisplay.textContent = "0.00 km";

            averageSpeedDisplay.textContent = "0.0 km/h";

            maxSpeedDisplay.textContent = "0.0 km/h";

            speedDisplay.textContent = "0";

            startButton.textContent = "STOP JOURNEY";

            pauseButton.disabled = false;

            pauseButton.textContent = "PAUSE JOURNEY";

            startTimer();

            startGPSTracking();

            requestCompassPermission();

            console.log("Journey Started");

        } else {

            stopJourney();
        }
    }
);


// -----------------------------------------
// 12. STOP JOURNEY
// -----------------------------------------

function stopJourney() {

    if (!journeyActive) {
        return;
    }

    const duration = getJourneyDuration();

    journeyActive = false;
    journeyPaused = false;

    stopTimer();

    stopGPSTracking();

    currentSpeed = 0;

    speedDisplay.textContent = "0";

    pauseButton.disabled = true;

    pauseButton.textContent = "PAUSE JOURNEY";

    startButton.textContent = "START JOURNEY";

    if (totalDistance > 0 || duration > 0) {

        const averageSpeed =
            totalMovingTime > 0
                ? (totalDistance / totalMovingTime) * 3600
                : 0;

        const completedJourney = {

            activity: activityMode.value.toUpperCase(),

            date: journeyStartDate
                ? journeyStartDate.toLocaleString()
                : new Date().toLocaleString(),

            distance:
                totalDistance.toFixed(2) + " km",

            duration:
                formatTime(duration),

            averageSpeed:
                averageSpeed.toFixed(1) + " km/h",

            maxSpeed:
                maxSpeed.toFixed(1) + " km/h"
        };

        journeyHistory.unshift(completedJourney);

        saveJourneyHistory();

        displayJourneyHistory();
    }

    updateJourneyDisplay();

    console.log("Journey Stopped");
}


// -----------------------------------------
// 13. PAUSE AND RESUME JOURNEY
// -----------------------------------------

pauseButton.addEventListener(
    "click",
    function() {

        if (!journeyActive) {
            return;
        }

        if (!journeyPaused) {

            journeyPaused = true;

        pauseStartTime = Date.now();

        stopTimer();

        durationDisplay.textContent =
        formatTime(getJourneyDuration());

        currentSpeed = 0;

            pauseButton.textContent =
                "RESUME JOURNEY";

            updateJourneyDisplay();

            console.log("Journey Paused");

        } else {

            totalPausedTime +=
                Date.now() - pauseStartTime;

            journeyPaused = false;

            lastPosition = null;
            lastValidPositionTime = null;

            startTimer();

            pauseButton.textContent =
                "PAUSE JOURNEY";

            console.log("Journey Resumed");
        }
    }
);


// -----------------------------------------
// 14. DIGITAL COMPASS
// -----------------------------------------

function requestCompassPermission() {

    if (
        typeof DeviceOrientationEvent !== "undefined" &&
        typeof DeviceOrientationEvent.requestPermission === "function"
    ) {

        DeviceOrientationEvent.requestPermission()

            .then(function(permissionState) {

                if (permissionState === "granted") {

                    window.addEventListener(
                        "deviceorientation",
                        handleCompass
                    );
                }

            })

            .catch(function(error) {

                console.log(
                    "Compass permission error:",
                    error
                );
            });

    } else {

        window.addEventListener(
            "deviceorientation",
            handleCompass
        );
    }
}


function handleCompass(event) {

    let heading = null;

    if (event.webkitCompassHeading !== undefined) {

        heading = event.webkitCompassHeading;

    } else if (event.alpha !== null) {

        heading = 360 - event.alpha;
    }

    if (heading === null) {
        return;
    }

    heading = (heading + 360) % 360;

    const compassDirection =
        document.getElementById("compassDirection");

    const compassDegree =
        document.getElementById("compassDegree");

    const compassNeedle =
        document.getElementById("compassNeedle");

    const directions = [
        "N",
        "NE",
        "E",
        "SE",
        "S",
        "SW",
        "W",
        "NW"
    ];

    const directionIndex =
        Math.round(heading / 45) % 8;

    compassDirection.textContent =
        directions[directionIndex];

    compassDegree.textContent =
        Math.round(heading) + "°";

    compassNeedle.style.transform =
        "rotate(" + heading + "deg)";
}


// -----------------------------------------
// 15. INITIALISE APPLICATION
// -----------------------------------------

displayJourneyHistory();

updateActivityMode();

console.log("TravelMate Loaded Successfully");