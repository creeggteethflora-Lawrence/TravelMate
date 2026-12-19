/* =========================================
   TravelMate - Main Application
   Version 1.1
   GPS Accuracy + Map Rotation + Blue Trail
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

const mapOrientationButton =
    document.getElementById("mapOrientationButton");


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
let lastGpsUpdateTime = 0;

let journeyStartDate = null;

// Route tracking
let routeSegments = [];
let currentRouteLine = null;
let savedRouteLayers = [];

const routeColor = "#2785FF";

// Map orientation
let orientationMode = "north";

let compassListening = false;
let compassHeading = null;

let gpsCourse = null;
let gpsCourseTime = 0;


// -----------------------------------------
// 3. JOURNEY HISTORY
// -----------------------------------------

let journeyHistory = [];

try {

    const storedHistory = JSON.parse(
        localStorage.getItem("travelMateHistory") || "[]"
    );

    journeyHistory = Array.isArray(storedHistory)
        ? storedHistory
        : [];

} catch (error) {

    console.warn("Could not read journey history:", error);

    journeyHistory = [];
}


function saveJourneyHistory() {

    try {

        localStorage.setItem(
            "travelMateHistory",
            JSON.stringify(journeyHistory)
        );

    } catch (error) {

        alert(
            "Your journey could not be saved. Your phone storage may be full."
        );

        console.error("History save error:", error);
    }
}


function escapeHTML(value) {

    return String(value).replace(/[&<>"']/g, character => ({

        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"

    }[character]));
}


function displayJourneyHistory() {

    const container =
        document.getElementById("journeyHistory");

    if (!container) return;

    if (journeyHistory.length === 0) {

        container.innerHTML = `
            <p class="empty-history">
                No journeys recorded yet.
            </p>
        `;

        return;
    }

    container.innerHTML = journeyHistory.map(
        (journey, index) => `

            <div class="history-entry">

                <h3>${escapeHTML(journey.activity || "Journey")}</h3>

                <p>${escapeHTML(journey.date || "")}</p>

                <p>Distance: ${escapeHTML(journey.distance || "0 km")}</p>

                <p>Duration: ${escapeHTML(journey.duration || "00:00:00")}</p>

                <p>Average Speed: ${escapeHTML(journey.averageSpeed || "0 km/h")}</p>

                <p>Maximum Speed: ${escapeHTML(journey.maxSpeed || "0 km/h")}</p>

                <button
                    class="history-action-button"
                    onclick="viewJourneyRoute(${index})"
                    ${journey.routeSegments &&
                    journey.routeSegments.some(segment => segment.length > 1)
                        ? ""
                        : "disabled"}>

                    VIEW ROUTE

                </button>

                <button
                    class="history-action-button"
                    onclick="deleteJourney(${index})">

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


// Clear all history

function clearAllHistory() {

    if (!confirm(
        "Are you sure you want to delete all journey history?"
    )) {
        return;
    }

    journeyHistory = [];

    localStorage.removeItem("travelMateHistory");

    displayJourneyHistory();

    clearSavedRouteLayers();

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

    map = L.map("map", {

        rotate: true,
        bearing: 0,
        rotateControl: false,
        touchRotate: true

    }).setView(
        [1.3521, 103.8198],
        13
    );

    L.tileLayer(
        "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
        {
            attribution:
                '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',

            maxZoom: 19
        }
    ).addTo(map);

    setTimeout(function () {

        map.invalidateSize();

    }, 250);
}


function createLocationIcon() {

    return L.divIcon({

        className: "user-location-icon",

        html: '<div class="location-dot"></div>',

        iconSize: [24, 24],

        iconAnchor: [12, 12]
    });
}


// -----------------------------------------
// 5. BLUE JOURNEY TRAIL
// -----------------------------------------

function clearCurrentRoute() {

    if (!map) return;

    if (currentRouteLine) {

        map.removeLayer(currentRouteLine);

        currentRouteLine = null;
    }

    routeSegments = [];
}


function clearSavedRouteLayers() {

    if (!map) return;

    savedRouteLayers.forEach(function (layer) {

        map.removeLayer(layer);

    });

    savedRouteLayers = [];
}


function beginNewRouteSegment() {

    if (!map) return;

    const segment = [];

    routeSegments.push(segment);

    currentRouteLine = L.polyline(
        segment,
        {
            color: "#2785FF",
            weight: 5,
            opacity: 0.9,
            lineCap: "round",
            lineJoin: "round"
        }
    ).addTo(map);
}


function addRoutePoint(latitude, longitude) {

    if (!map) return;

    if (!currentRouteLine) {

        beginNewRouteSegment();
    }

    const point = [
        latitude,
        longitude
    ];

    const segment =
        routeSegments[routeSegments.length - 1];

    const previous =
        segment[segment.length - 1];

    if (previous) {

        const gap = calculateDistance(
            previous[0],
            previous[1],
            latitude,
            longitude
        );

        if (gap < 0.002) {
            return;
        }
    }

    segment.push(point);

    currentRouteLine.addLatLng(point);
}


// View a previously saved route

function viewJourneyRoute(index) {

    if (!map) return;

    const journey = journeyHistory[index];

    if (
        !journey ||
        !Array.isArray(journey.routeSegments)
    ) {
        return;
    }

    clearSavedRouteLayers();

    clearCurrentRoute();

    const allPoints = [];

    journey.routeSegments.forEach(function (segment) {

        if (
            !Array.isArray(segment) ||
            segment.length < 2
        ) {
            return;
        }

        const layer = L.polyline(
            segment,
            {
                color: "#2785FF",
                weight: 5,
                opacity: 0.95,
                lineCap: "round",
                lineJoin: "round"
            }
        ).addTo(map);

        savedRouteLayers.push(layer);

        segment.forEach(function (point) {

            allPoints.push(point);

        });
    });

    if (allPoints.length > 0) {

        map.fitBounds(
            L.latLngBounds(allPoints).pad(0.15)
        );

    } else {

        alert("There is no recorded route for this journey.");
    }
}


// -----------------------------------------
// 6. MAP ROTATION
// -----------------------------------------

function setMapBearing(heading) {

    if (
        !map ||
        typeof map.setBearing !== "function" ||
        heading === null ||
        !Number.isFinite(heading)
    ) {
        return;
    }

    const targetBearing =
        ((360 - heading) % 360 + 360) % 360;

    try {

        map.setBearing(
            targetBearing,
            {
                animate: false
            }
        );

    } catch (error) {

        console.warn(
            "Map rotation unavailable:",
            error
        );
    }
}


function getBestHeading() {

    const now = Date.now();

    if (
        gpsCourse !== null &&
        now - gpsCourseTime < 8000
    ) {

        return gpsCourse;
    }

    return compassHeading;
}


function updateMapOrientation() {

    if (!mapOrientationButton) return;

    if (orientationMode === "north") {

        mapOrientationButton.textContent = "NORTH-UP";

        if (
            map &&
            typeof map.resetNorth === "function"
        ) {

            map.resetNorth({
                animate: false
            });
        }

    } else {

        mapOrientationButton.textContent = "DIRECTION-UP";

        const heading = getBestHeading();

        if (heading !== null) {

            setMapBearing(heading);
        }
    }
}


if (mapOrientationButton) {

    mapOrientationButton.addEventListener(
        "click",
        function () {

            orientationMode =
                orientationMode === "north"
                    ? "direction"
                    : "north";

            updateMapOrientation();

        }
    );
}


// -----------------------------------------
// 7. GPS SPEED FILTERING
// -----------------------------------------

function maximumPlausibleSpeed() {

    const limits = {

        walking: 12,
        jogging: 25,
        cycling: 85,
        driving: 200,
        motorcycle: 200

    };

    return limits[activityMode.value] || 200;
}


// -----------------------------------------
// 8. START GPS TRACKING
// -----------------------------------------

function startGPSTracking() {

    if (!navigator.geolocation) {

        alert("GPS is not supported by this device.");

        return;
    }

    stopGPSTracking();

    gpsWatchId = navigator.geolocation.watchPosition(

        handleGPSPosition,

        function (error) {

            console.log(
                "GPS Error:",
                error.message
            );

            if (error.code === 1) {

                alert(
                    "Location permission is blocked. Please allow TravelMate to access your location in iPhone Settings or Safari website settings."
                );
            }
        },

        {
            enableHighAccuracy: true,
            maximumAge: 1000,
            timeout: 20000
        }
    );
}


// -----------------------------------------
// 9. PROCESS GPS POSITION
// -----------------------------------------

function handleGPSPosition(position) {

    const latitude = position.coords.latitude;
    const longitude = position.coords.longitude;
    const accuracy = position.coords.accuracy;

    const now = Date.now();

    const currentPosition = [
        latitude,
        longitude
    ];

    // Update location marker and accuracy circle

    if (
        map &&
        Number.isFinite(latitude) &&
        Number.isFinite(longitude)
    ) {

        if (!userMarker) {

            userMarker = L.marker(
                currentPosition,
                {
                    icon: createLocationIcon()
                }
            ).addTo(map);

            accuracyCircle = L.circle(
                currentPosition,
                {
                    radius: accuracy || 0,
                    color: "#2785FF",
                    weight: 1,
                    fillColor: "#2785FF",
                    fillOpacity: 0.08
                }
            ).addTo(map);

            map.setView(
                currentPosition,
                16,
                {
                    animate: false
                }
            );

        } else {

            userMarker.setLatLng(currentPosition);

            accuracyCircle.setLatLng(currentPosition);

            accuracyCircle.setRadius(
                Number.isFinite(accuracy)
                    ? accuracy
                    : 0
            );

            // FOLLOW ME:
            // Keep the blue marker at the map centre.

            map.panTo(
                currentPosition,
                {
                    animate: false
                }
            );
        }
    }

    if (!journeyActive || journeyPaused) {
        return;
    }

    // Reject inaccurate GPS fixes

    if (
        !Number.isFinite(accuracy) ||
        accuracy > 25
    ) {

        lastPosition = null;
        lastValidPositionTime = null;

        return;
    }

    // First valid GPS position

    if (
        lastPosition === null ||
        lastValidPositionTime === null
    ) {

        lastPosition = {
            latitude,
            longitude
        };

        lastValidPositionTime = now;
        lastGpsUpdateTime = now;

        addRoutePoint(
            latitude,
            longitude
        );

        return;
    }

    const elapsedSeconds =
        (now - lastValidPositionTime) / 1000;

    if (elapsedSeconds < 0.8) {
        return;
    }

    // Reset after a long GPS interruption

    if (elapsedSeconds > 10) {

        lastPosition = {
            latitude,
            longitude
        };

        lastValidPositionTime = now;
        lastGpsUpdateTime = now;

        beginNewRouteSegment();

        addRoutePoint(
            latitude,
            longitude
        );

        currentSpeed = 0;

        updateJourneyDisplay();

        return;
    }

    const distanceKm = calculateDistance(
        lastPosition.latitude,
        lastPosition.longitude,
        latitude,
        longitude
    );

    const distanceMetres = distanceKm * 1000;

    const previousPosition = lastPosition;

    lastPosition = {
        latitude,
        longitude
    };

    lastValidPositionTime = now;
    lastGpsUpdateTime = now;

    // Ignore small GPS movement noise

    const minimumMovementMetres =
        Math.max(
            2.5,
            Math.min(6, accuracy * 0.12)
        );

    if (distanceMetres < minimumMovementMetres) {

        currentSpeed *= 0.65;

        if (currentSpeed < 0.4) {
            currentSpeed = 0;
        }

        updateJourneyDisplay();

        return;
    }

    // Calculate speed

    const calculatedSpeed =
        (distanceKm / elapsedSeconds) * 3600;

    if (
        !Number.isFinite(calculatedSpeed) ||
        calculatedSpeed > maximumPlausibleSpeed()
    ) {

        currentSpeed *= 0.35;

        if (currentSpeed < 0.4) {
            currentSpeed = 0;
        }

        updateJourneyDisplay();

        return;
    }

    // Calculate direction of travel

    if (calculatedSpeed >= 1.5) {

        gpsCourse = calculateBearing(
            previousPosition.latitude,
            previousPosition.longitude,
            latitude,
            longitude
        );

        gpsCourseTime = now;

        if (orientationMode === "direction") {
            setMapBearing(gpsCourse);
        }
    }

    // Accumulate distance and moving time

    totalDistance += distanceKm;
    totalMovingTime += elapsedSeconds;

    // Smooth speedometer reading

    if (currentSpeed === 0) {

        currentSpeed = calculatedSpeed;

    } else {

        currentSpeed =
            currentSpeed +
            0.38 * (calculatedSpeed - currentSpeed);
    }

    if (currentSpeed > maxSpeed) {
        maxSpeed = currentSpeed;
    }

    // Draw blue journey trail

    addRoutePoint(
        latitude,
        longitude
    );

    updateJourneyDisplay();
}


// -----------------------------------------
// 10. STOP GPS TRACKING
// -----------------------------------------

function stopGPSTracking() {

    if (
        gpsWatchId !== null &&
        navigator.geolocation
    ) {

        navigator.geolocation.clearWatch(
            gpsWatchId
        );

        gpsWatchId = null;
    }
}


// -----------------------------------------
// 11. DISTANCE CALCULATION
// -----------------------------------------

function calculateDistance(
    lat1,
    lon1,
    lat2,
    lon2
) {

    const earthRadius = 6371;

    const dLat =
        (lat2 - lat1) * Math.PI / 180;

    const dLon =
        (lon2 - lon1) * Math.PI / 180;

    const a =

        Math.sin(dLat / 2) ** 2 +

        Math.cos(lat1 * Math.PI / 180) *

        Math.cos(lat2 * Math.PI / 180) *

        Math.sin(dLon / 2) ** 2;

    return earthRadius * 2 *
        Math.atan2(
            Math.sqrt(a),
            Math.sqrt(1 - a)
        );
}


// -----------------------------------------
// 12. BEARING CALCULATION
// -----------------------------------------

function calculateBearing(
    lat1,
    lon1,
    lat2,
    lon2
) {

    const toRad = value =>
        value * Math.PI / 180;

    const toDeg = value =>
        value * 180 / Math.PI;

    const phi1 = toRad(lat1);

    const phi2 = toRad(lat2);

    const deltaLambda =
        toRad(lon2 - lon1);

    const y =
        Math.sin(deltaLambda) * Math.cos(phi2);

    const x =

        Math.cos(phi1) * Math.sin(phi2) -

        Math.sin(phi1) * Math.cos(phi2) *
        Math.cos(deltaLambda);

    return (
        toDeg(Math.atan2(y, x)) + 360
    ) % 360;
}


// -----------------------------------------
// 13. TIMER
// -----------------------------------------

function formatTime(seconds) {

    const safeSeconds =
        Math.max(0, Math.floor(seconds));

    const hours =
        Math.floor(safeSeconds / 3600);

    const minutes =
        Math.floor((safeSeconds % 3600) / 60);

    const remainingSeconds =
        safeSeconds % 60;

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


    // Remove stale speed when GPS stops updating

    if (
        lastGpsUpdateTime &&
        Date.now() - lastGpsUpdateTime > 6000 &&
        currentSpeed !== 0
    ) {

        currentSpeed = 0;

        updateJourneyDisplay();
    }
}


function startTimer() {

    stopTimer();

    timerInterval = setInterval(
        updateTimer,
        1000
    );
}


function stopTimer() {

    if (timerInterval !== null) {

        clearInterval(timerInterval);
    }

    timerInterval = null;
}


function getJourneyDuration() {

    if (journeyPaused) {

        return Math.floor(
            (
                pauseStartTime -
                startTime -
                totalPausedTime
            ) / 1000
        );
    }

    return Math.floor(
        (
            Date.now() -
            startTime -
            totalPausedTime
        ) / 1000
    );
}


// -----------------------------------------
// 14. JOURNEY DISPLAY
// -----------------------------------------

function updateJourneyDisplay() {

    const averageSpeed =
        totalMovingTime > 0
            ? (totalDistance / totalMovingTime) * 3600
            : 0;

    distanceDisplay.textContent =
        totalDistance.toFixed(2) + " km";

    averageSpeedDisplay.textContent =
        averageSpeed.toFixed(1) + " km/h";

    maxSpeedDisplay.textContent =
        maxSpeed.toFixed(1) + " km/h";

    speedDisplay.textContent =
        currentSpeed.toFixed(1);

    updatePace();
}


// -----------------------------------------
// 15. PACE CALCULATION
// -----------------------------------------

function updatePace() {

    const mode = activityMode.value;

    if (
        mode === "walking" ||
        mode === "jogging"
    ) {

        if (
            currentSpeed > 0 &&
            currentSpeed < 30
        ) {

            const pace = 60 / currentSpeed;

            const minutes = Math.floor(pace);

            const seconds =
                Math.round(
                    (pace - minutes) * 60
                );

            const paceText =

                minutes + ":" +

                String(seconds).padStart(2, "0") +

                " min/km";

            paceDisplay.textContent =
                "PACE: " + paceText;

            paceStat.textContent =
                paceText;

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
// 16. ACTIVITY MODE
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
// 17. DIGITAL COMPASS
// -----------------------------------------

function requestCompassPermission() {

    if (compassListening) {
        return;
    }

    function enableCompass() {

        if (!compassListening) {

            window.addEventListener(
                "deviceorientation",
                handleCompass,
                true
            );

            compassListening = true;
        }
    }


    if (
        typeof DeviceOrientationEvent !== "undefined" &&
        typeof DeviceOrientationEvent.requestPermission === "function"
    ) {

        DeviceOrientationEvent.requestPermission()

            .then(function(permissionState) {

                if (permissionState === "granted") {

                    enableCompass();

                } else {

                    console.log(
                        "Compass permission was not granted."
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

        enableCompass();
    }
}


function handleCompass(event) {

    let heading = null;

    if (
        typeof event.webkitCompassHeading === "number"
    ) {

        heading = event.webkitCompassHeading;

    } else if (
        typeof event.alpha === "number"
    ) {

        heading = 360 - event.alpha;
    }


    if (
        heading === null ||
        !Number.isFinite(heading)
    ) {
        return;
    }

    heading = (heading + 360) % 360;

    compassHeading = heading;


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


    const compassDirection =
        document.getElementById("compassDirection");

    const compassDegree =
        document.getElementById("compassDegree");

    const compassNeedle =
        document.getElementById("compassNeedle");


    if (compassDirection) {

        compassDirection.textContent =
            directions[directionIndex];
    }

    if (compassDegree) {

        compassDegree.textContent =
            Math.round(heading) + "°";
    }

    if (compassNeedle) {

        compassNeedle.style.transform =
            "rotate(" + heading + "deg)";
    }


    // Use compass when GPS movement direction is unavailable

    if (
        orientationMode === "direction" &&
        (
            gpsCourse === null ||
            Date.now() - gpsCourseTime > 8000
        )
    ) {

        setMapBearing(heading);
    }
}


// -----------------------------------------
// 18. START JOURNEY
// -----------------------------------------

startButton.addEventListener(
    "click",
    function() {

        if (journeyActive) {

            stopJourney();

            return;
        }

        journeyActive = true;

        journeyPaused = false;

        totalDistance = 0;

        maxSpeed = 0;

        currentSpeed = 0;

        totalMovingTime = 0;

        lastPosition = null;

        lastValidPositionTime = null;

        lastGpsUpdateTime = 0;

        gpsCourse = null;

        gpsCourseTime = 0;

        totalPausedTime = 0;

        startTime = Date.now();

        journeyStartDate = new Date();


        clearCurrentRoute();

        clearSavedRouteLayers();

        beginNewRouteSegment();


        durationDisplay.textContent = "00:00:00";

        distanceDisplay.textContent = "0.00 km";

        averageSpeedDisplay.textContent = "0.0 km/h";

        maxSpeedDisplay.textContent = "0.0 km/h";

        speedDisplay.textContent = "0";


        startButton.textContent = "STOP JOURNEY";

        pauseButton.disabled = false;

        pauseButton.textContent = "PAUSE JOURNEY";


        updatePace();

        startTimer();

        startGPSTracking();

        requestCompassPermission();


        console.log("Journey Started");
    }
);


// -----------------------------------------
// 19. STOP JOURNEY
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


    if (
        totalDistance > 0 ||
        duration > 0
    ) {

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
                maxSpeed.toFixed(1) + " km/h",

            routeSegments:
                routeSegments.map(function(segment) {

                    return segment.map(function(point) {

                        return [
                            point[0],
                            point[1]
                        ];
                    });
                })
        };


        journeyHistory.unshift(completedJourney);

        if (journeyHistory.length > 50) {

            journeyHistory =
                journeyHistory.slice(0, 50);
        }

        saveJourneyHistory();

        displayJourneyHistory();
    }


    updateJourneyDisplay();

    currentRouteLine = null;

    console.log("Journey Stopped");
}


// -----------------------------------------
// 20. PAUSE AND RESUME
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

            currentSpeed = 0;

            durationDisplay.textContent =
                formatTime(getJourneyDuration());

            pauseButton.textContent =
                "RESUME JOURNEY";


            // Do not connect the route across a pause

            currentRouteLine = null;

            lastPosition = null;

            lastValidPositionTime = null;


            updateJourneyDisplay();

            console.log("Journey Paused");

        } else {

            totalPausedTime +=
                Date.now() - pauseStartTime;

            journeyPaused = false;

            lastPosition = null;

            lastValidPositionTime = null;

            currentRouteLine = null;

            beginNewRouteSegment();

            startTimer();

            pauseButton.textContent =
                "PAUSE JOURNEY";

            console.log("Journey Resumed");
        }
    }
);


// -----------------------------------------
// 21. INITIALISE APPLICATION
// -----------------------------------------

displayJourneyHistory();

updateActivityMode();

updateMapOrientation();

console.log(
    "TravelMate Version 1.1 Loaded Successfully"
);
