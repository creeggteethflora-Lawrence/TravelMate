/* =========================================
   TravelMate - Main Application
   Version 1.3
   Improved GPS Speed + Route Filtering
   Follow Me + Direction-Up Map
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

let lastGpsUpdateTime = 0;
let journeyStartDate = null;

let lastRoutePosition = null;
let lastDistancePosition = null;

let routeSegments = [];
let currentRouteLine = null;
let currentJourneyRouteLayers = [];
let savedRouteLayers = [];

const routeColor = "#2785FF";

let speedSamples = [];
let stationarySince = null;
let lastSpeedCalculationTime = 0;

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

                <div class="history-actions">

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
                        onclick="saveJourneyPDF(${index})">
                        SAVE AS PDF
                    </button>

                    <button
                        class="history-action-button"
                        onclick="shareJourneyPDF(${index})">
                        SHARE
                    </button>

                    <button
                        class="history-action-button"
                        onclick="deleteJourney(${index})">
                        DELETE JOURNEY
                    </button>

                </div>

            </div>

        `
    ).join("");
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

    if (map) {

        currentJourneyRouteLayers.forEach(function(layer) {

            map.removeLayer(layer);

        });
    }

    currentJourneyRouteLayers = [];

    currentRouteLine = null;

    routeSegments = [];

    lastRoutePosition = null;
    lastDistancePosition = null;
}


function clearSavedRouteLayers() {

    if (!map) return;

    savedRouteLayers.forEach(function(layer) {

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
            color: routeColor,
            weight: 5,
            opacity: 0.9,
            lineCap: "round",
            lineJoin: "round"
        }
    ).addTo(map);

    currentJourneyRouteLayers.push(currentRouteLine);
}


function addRoutePoint(latitude, longitude) {

    if (!map) return;

    if (!currentRouteLine) {

        beginNewRouteSegment();
    }

    const point = [latitude, longitude];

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

        if (gap < 0.0015) return;
    }

    segment.push(point);

    currentRouteLine.addLatLng(point);
}


function breakRouteSegment() {

    currentRouteLine = null;

    lastRoutePosition = null;

    lastDistancePosition = null;
}


function recordRoutePosition(latitude, longitude, accuracy, now) {

    const current = {
        latitude,
        longitude,
        accuracy,
        time: now
    };

    if (!lastRoutePosition) {

        if (
            routeSegments.length === 0 ||
            routeSegments[routeSegments.length - 1].length > 0
        ) {

            beginNewRouteSegment();
        }

        lastRoutePosition = current;

        lastDistancePosition = current;

        addRoutePoint(latitude, longitude);

        return;
    }

    const elapsed =
        (now - lastRoutePosition.time) / 1000;

    if (elapsed <= 0) return;

    if (elapsed > 8) {

        breakRouteSegment();

        beginNewRouteSegment();

        lastRoutePosition = current;
        lastDistancePosition = current;

        addRoutePoint(latitude, longitude);

        return;
    }

    const distanceKm = calculateDistance(
        lastRoutePosition.latitude,
        lastRoutePosition.longitude,
        latitude,
        longitude
    );

    const distanceMetres = distanceKm * 1000;

    const maximumSpeed =
        maximumPlausibleSpeed() / 3.6;

    const accuracyAllowance = Math.min(
        12,
        Math.max(
            4,
            (accuracy + lastRoutePosition.accuracy) * 0.30
        )
    );

    const maximumDistance =
        maximumSpeed * elapsed + accuracyAllowance;

    if (distanceMetres > maximumDistance) {

        breakRouteSegment();

        beginNewRouteSegment();

        lastRoutePosition = current;
        lastDistancePosition = current;

        addRoutePoint(latitude, longitude);

        return;
    }

    if (distanceMetres < 2) {

        return;
    }

    totalDistance += distanceKm;

    lastRoutePosition = current;
    lastDistancePosition = current;

    addRoutePoint(latitude, longitude);
}


// -----------------------------------------
// 6. VIEW SAVED JOURNEY ROUTE
// -----------------------------------------

function viewJourneyRoute(index) {

    if (!map) return;

    const journey = journeyHistory[index];

    if (
        !journey ||
        !Array.isArray(journey.routeSegments)
    ) return;

    clearSavedRouteLayers();

    clearCurrentRoute();

    const allPoints = [];

    journey.routeSegments.forEach(function (segment) {

        if (
            !Array.isArray(segment) ||
            segment.length < 2
        ) return;

        const layer = L.polyline(
            segment,
            {
                color: routeColor,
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
// 7. MAP ROTATION
// -----------------------------------------

function setMapBearing(heading) {

    if (
        !map ||
        typeof map.setBearing !== "function" ||
        heading === null ||
        !Number.isFinite(heading)
    ) return;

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

        console.warn("Map rotation unavailable:", error);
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
// 8. ACTIVITY SPEED LIMITS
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
// 9. RESET GPS FILTERS
// -----------------------------------------

function resetSpeedTracking() {

    speedSamples = [];

    stationarySince = null;

    lastSpeedCalculationTime = 0;

    currentSpeed = 0;

    lastGpsUpdateTime = 0;

    gpsCourse = null;
    gpsCourseTime = 0;
}


// -----------------------------------------
// 10. INDEPENDENT SPEED CALCULATION
// -----------------------------------------

function calculateFilteredSpeed(latitude, longitude, accuracy, now) {

    if (accuracy > 25) return;

    speedSamples.push({

        latitude,
        longitude,
        accuracy,
        time: now

    });

    speedSamples = speedSamples.filter(function (sample) {

        return now - sample.time <= 5000;

    });

    if (speedSamples.length < 2) return;

    const newest =
        speedSamples[speedSamples.length - 1];

    let oldest = null;

    for (let i = 0; i < speedSamples.length - 1; i++) {

        if (
            newest.time - speedSamples[i].time >= 2000
        ) {

            oldest = speedSamples[i];

            break;
        }
    }

    if (!oldest) return;

    const elapsedSeconds =
        (newest.time - oldest.time) / 1000;

    if (elapsedSeconds <= 0) return;

    const distanceKm = calculateDistance(
        oldest.latitude,
        oldest.longitude,
        newest.latitude,
        newest.longitude
    );

    const distanceMetres = distanceKm * 1000;

    const noiseThreshold = Math.min(
        3.5,
        Math.max(
            2,
            (oldest.accuracy + newest.accuracy) * 0.07
        )
    );

    if (distanceMetres < noiseThreshold) {

        if (stationarySince === null) {

            stationarySince = oldest.time;
        }

        if (now - stationarySince >= 2500) {

            currentSpeed = 0;

            updateJourneyDisplay();
        }

        lastSpeedCalculationTime = now;

        return;
    }

    stationarySince = null;

    const calculatedSpeed =
        (distanceKm / elapsedSeconds) * 3600;

    if (
        !Number.isFinite(calculatedSpeed) ||
        calculatedSpeed > maximumPlausibleSpeed()
    ) {

        return;
    }

    if (calculatedSpeed < 0.5) {

        if (stationarySince === null) {

            stationarySince = oldest.time;
        }

        return;
    }

    if (lastSpeedCalculationTime > 0) {

        const interval =
            (now - lastSpeedCalculationTime) / 1000;

        if (
            calculatedSpeed >= 0.8 &&
            interval > 0 &&
            interval <= 4
        ) {

            totalMovingTime += interval;
        }
    }

    lastSpeedCalculationTime = now;

    if (currentSpeed === 0) {

        currentSpeed = calculatedSpeed;

    } else {

        currentSpeed +=
            0.55 * (calculatedSpeed - currentSpeed);
    }

    if (currentSpeed < 0.3) {

        currentSpeed = 0;
    }

    if (currentSpeed > maxSpeed) {

        maxSpeed = currentSpeed;
    }

    updateJourneyDisplay();
}


// -----------------------------------------
// 11. GPS TRACKING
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

            console.log("GPS Error:", error.message);

            if (error.code === 1) {

                alert(
                    "Location permission is blocked. Please allow TravelMate to access your location in iPhone Settings or Safari website settings."
                );
            }
        },

        {
            enableHighAccuracy: true,
            maximumAge: 0,
            timeout: 20000
        }
    );
}


// -----------------------------------------
// 12. PROCESS GPS POSITION
// -----------------------------------------

function handleGPSPosition(position) {

    const latitude = position.coords.latitude;
    const longitude = position.coords.longitude;
    const accuracy = position.coords.accuracy;

    const now = Date.now();

    if (
        !Number.isFinite(latitude) ||
        !Number.isFinite(longitude)
    ) return;

    const currentPosition = [
        latitude,
        longitude
    ];

    if (map) {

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
                    color: routeColor,
                    weight: 1,
                    fillColor: routeColor,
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

            if (accuracyCircle) {

                accuracyCircle.setLatLng(currentPosition);

                accuracyCircle.setRadius(
                    Number.isFinite(accuracy)
                        ? accuracy
                        : 0
                );
            }

            map.panTo(
                currentPosition,
                {
                    animate: false
                }
            );
        }
    }

    if (!journeyActive || journeyPaused) return;

    if (
        !Number.isFinite(accuracy) ||
        accuracy > 25
    ) {

        breakRouteSegment();

        speedSamples = [];

        stationarySince = null;

        lastSpeedCalculationTime = 0;

        return;
    }

    lastGpsUpdateTime = now;

    recordRoutePosition(
        latitude,
        longitude,
        accuracy,
        now
    );

    calculateFilteredSpeed(
        latitude,
        longitude,
        accuracy,
        now
    );

    if (speedSamples.length >= 2) {

        const previous =
            speedSamples[speedSamples.length - 2];

        const courseDistance = calculateDistance(
            previous.latitude,
            previous.longitude,
            latitude,
            longitude
        );

        if (
            courseDistance > 0.003 &&
            currentSpeed >= 1.5
        ) {

            gpsCourse = calculateBearing(
                previous.latitude,
                previous.longitude,
                latitude,
                longitude
            );

            gpsCourseTime = now;

            if (orientationMode === "direction") {

                setMapBearing(gpsCourse);
            }
        }
    }

    updateJourneyDisplay();
}


// -----------------------------------------
// 13. STOP GPS TRACKING
// -----------------------------------------

function stopGPSTracking() {

    if (
        gpsWatchId !== null &&
        navigator.geolocation
    ) {

        navigator.geolocation.clearWatch(gpsWatchId);

        gpsWatchId = null;
    }
}


// -----------------------------------------
// 14. DISTANCE CALCULATION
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
// 15. BEARING CALCULATION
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
// 16. TIMER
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

    if (!journeyActive || journeyPaused) return;

    const elapsed =
        Math.floor(
            (Date.now() - startTime - totalPausedTime) / 1000
        );

    durationDisplay.textContent =
        formatTime(elapsed);

    if (
        lastGpsUpdateTime &&
        Date.now() - lastGpsUpdateTime > 3500 &&
        currentSpeed !== 0
    ) {

        currentSpeed = 0;

        speedSamples = [];

        stationarySince = null;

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
// 17. JOURNEY DISPLAY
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
// 18. PACE CALCULATION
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
                Math.round((pace - minutes) * 60);

            let adjustedMinutes = minutes;
            let adjustedSeconds = seconds;

            if (adjustedSeconds >= 60) {

                adjustedMinutes++;
                adjustedSeconds = 0;
            }

            const paceText =

                adjustedMinutes + ":" +

                String(adjustedSeconds).padStart(2, "0") +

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
// 19. ACTIVITY MODE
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
// 20. DIGITAL COMPASS
// -----------------------------------------

function requestCompassPermission() {

    if (compassListening) return;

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
    ) return;

    heading = (heading + 360) % 360;

    compassHeading = heading;

    const directions = [
        "N", "NE", "E", "SE",
        "S", "SW", "W", "NW"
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
// 21. START JOURNEY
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

        totalPausedTime = 0;

        startTime = Date.now();

        journeyStartDate = new Date();

        resetSpeedTracking();

        lastRoutePosition = null;
        lastDistancePosition = null;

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

        console.log("TravelMate Version 1.3 Journey Started");
    }
);


// -----------------------------------------
// 22. STOP JOURNEY
// -----------------------------------------

function stopJourney() {

    if (!journeyActive) return;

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

                        return [point[0], point[1]];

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

    savedRouteLayers.push(
        ...currentJourneyRouteLayers
    );

    currentJourneyRouteLayers = [];

    currentRouteLine = null;

    resetSpeedTracking();

    console.log("Journey Stopped");
}


// -----------------------------------------
// 23. PAUSE AND RESUME
// -----------------------------------------

pauseButton.addEventListener(
    "click",
    function() {

        if (!journeyActive) return;

        if (!journeyPaused) {

            journeyPaused = true;

            pauseStartTime = Date.now();

            stopTimer();

            currentSpeed = 0;

            durationDisplay.textContent =
                formatTime(getJourneyDuration());

            pauseButton.textContent =
                "RESUME JOURNEY";

            currentRouteLine = null;

            lastRoutePosition = null;
            lastDistancePosition = null;

            resetSpeedTracking();

            updateJourneyDisplay();

            console.log("Journey Paused");

        } else {

            totalPausedTime +=
                Date.now() - pauseStartTime;

            journeyPaused = false;

            resetSpeedTracking();

            lastRoutePosition = null;
            lastDistancePosition = null;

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
// 24. INITIALISE APPLICATION
// -----------------------------------------

displayJourneyHistory();

updateActivityMode();

updateMapOrientation();

console.log(
    "TravelMate Version 1.3 Loaded Successfully"
);


// =========================================
// 25. TRAVELMATE JOURNEY PDF REPORT
// Version 2.0 - Start & End Locations
// =========================================

function saveJourneyPDF(index) {

    const journey = journeyHistory[index];

    if (!journey) {
        alert("Journey record not found.");
        return;
    }

    const routeSegments = journey.routeSegments || [];

    const validSegments = routeSegments.filter(
        segment => Array.isArray(segment) && segment.length > 1
    );

    const firstSegment = validSegments[0];
    const lastSegment = validSegments[validSegments.length - 1];

    const startPoint = firstSegment ? firstSegment[0] : null;

    const endPoint = lastSegment
        ? lastSegment[lastSegment.length - 1]
        : null;

    const reportWindow = window.open("", "_blank");

    if (!reportWindow) {
        alert("Please allow pop-ups to create your journey report.");
        return;
    }

    const safeJourney = {

        activity: journey.activity || "Journey",
        date: journey.date || "",
        distance: journey.distance || "0 km",
        duration: journey.duration || "00:00:00",
        averageSpeed: journey.averageSpeed || "0 km/h",
        maxSpeed: journey.maxSpeed || "0 km/h"
    };

    const safeSegments = JSON.stringify(validSegments)
        .replace(/</g, "\\u003c");

    const safeDetails = JSON.stringify(safeJourney)
        .replace(/</g, "\\u003c");

    const safeStart = JSON.stringify(startPoint)
        .replace(/</g, "\\u003c");

    const safeEnd = JSON.stringify(endPoint)
        .replace(/</g, "\\u003c");

    reportWindow.document.write(`
        <!DOCTYPE html>
        <html lang="en">

        <head>

            <meta charset="UTF-8">
            <meta name="viewport" content="width=device-width, initial-scale=1">

            <title>TravelMate Journey Report</title>

            <link
                rel="stylesheet"
                href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css"
            >

            <style>

                * {
                    box-sizing: border-box;
                }

                body {
                    margin: 0;
                    font-family: Arial, sans-serif;
                    color: #172536;
                    background: #e9eef3;
                }

                .report-page {
                    width: 210mm;
                    min-height: 297mm;
                    margin: 20px auto;
                    padding: 22mm;
                    background: white;
                    position: relative;
                    page-break-after: always;
                }

                .brand {
                    color: #159B83;
                    font-size: 30px;
                    font-weight: bold;
                    letter-spacing: 2px;
                }

                .subtitle {
                    color: #64748b;
                    margin-top: 8px;
                }

                h1 {
                    font-size: 30px;
                    margin-top: 55px;
                }

                h2 {
                    color: #159B83;
                    border-bottom: 2px solid #159B83;
                    padding-bottom: 10px;
                }

                .stat {
                    padding: 16px;
                    margin: 14px 0;
                    background: #f0f5f7;
                    border-radius: 10px;
                }

                .stat strong {
                    display: block;
                    margin-bottom: 6px;
                    color: #64748b;
                    font-size: 12px;
                }

                .stat span {
                    font-size: 21px;
                    font-weight: bold;
                    overflow-wrap: anywhere;
                }

                .location-stat {
                    padding: 12px 16px;
                    margin: 10px 0;
                    background: #edf7f4;
                    border-left: 4px solid #159B83;
                    border-radius: 8px;
                }

                .location-stat strong {
                    display: block;
                    margin-bottom: 6px;
                    color: #64748b;
                    font-size: 12px;
                }

                .location-stat span {
                    font-size: 14px;
                    line-height: 1.5;
                    overflow-wrap: anywhere;
                }

                #report-map {
                    width: 100%;
                    height: 145mm;
                    margin-top: 20px;
                    border-radius: 8px;
                }

                .footer {
                    position: absolute;
                    bottom: 12mm;
                    left: 22mm;
                    right: 22mm;
                    border-top: 1px solid #ddd;
                    padding-top: 10px;
                    color: #64748b;
                    font-size: 11px;
                }

                .report-actions {
                    text-align: center;
                    padding: 20px;
                }

                .report-actions button {
                    padding: 14px 22px;
                    margin: 5px;
                    border: none;
                    border-radius: 8px;
                    background: #159B83;
                    color: white;
                    font-weight: bold;
                    cursor: pointer;
                }

                @page {
                    size: A4;
                    margin: 0;
                }

                @media print {

                    body {
                        background: white;
                    }

                    .report-page {
                        margin: 0;
                        width: 210mm;
                        min-height: 297mm;
                        box-shadow: none;
                    }

                    .report-actions {
                        display: none;
                    }

                    .leaflet-control-attribution {
                        font-size: 8px !important;
                    }
                }

            </style>

        </head>

        <body>

            <div class="report-actions">

                <button onclick="window.print()">
                    PRINT / SAVE AS PDF
                </button>

                <p id="location-status">
                    Preparing journey locations...
                </p>

            </div>


            <!-- PAGE 1: JOURNEY OVERVIEW -->

            <section class="report-page">

                <div class="brand">TRAVELMATE</div>

                <p class="subtitle">
                    YOUR JOURNEY. YOUR DIRECTION.
                </p>

                <h1>Journey Overview</h1>

                <p id="cover-activity"></p>

                <p id="cover-date"></p>

                <div class="location-stat">
                    <strong>STARTING LOCATION</strong>
                    <span id="start-location">Finding location...</span>
                </div>

                <div class="location-stat">
                    <strong>ENDING LOCATION</strong>
                    <span id="end-location">Finding location...</span>
                </div>

                <div class="stat">
                    <strong>TOTAL DISTANCE</strong>
                    <span id="cover-distance"></span>
                </div>

                <div class="stat">
                    <strong>JOURNEY DURATION</strong>
                    <span id="cover-duration"></span>
                </div>

                <div class="footer">
                    TravelMate Journey Report · Page 1 of 4
                </div>

            </section>


            <!-- PAGE 2: JOURNEY MAP -->

            <section class="report-page">

                <div class="brand">TRAVELMATE</div>

                <h2>Journey Route Map</h2>

                <p>Your recorded GPS trail</p>

                <div id="report-map"></div>

                <div class="footer">
                    © OpenStreetMap contributors · Page 2 of 4
                </div>

            </section>


            <!-- PAGE 3: PERFORMANCE -->

            <section class="report-page">

                <div class="brand">TRAVELMATE</div>

                <h2>Speed & Performance</h2>

                <div class="stat">
                    <strong>AVERAGE SPEED</strong>
                    <span id="average-speed"></span>
                </div>

                <div class="stat">
                    <strong>MAXIMUM SPEED</strong>
                    <span id="maximum-speed"></span>
                </div>

                <div class="stat">
                    <strong>TOTAL DISTANCE</strong>
                    <span id="performance-distance"></span>
                </div>

                <div class="stat">
                    <strong>TOTAL DURATION</strong>
                    <span id="performance-duration"></span>
                </div>

                <div class="footer">
                    TravelMate Journey Report · Page 3 of 4
                </div>

            </section>


            <!-- PAGE 4: JOURNEY DETAILS -->

            <section class="report-page">

                <div class="brand">TRAVELMATE</div>

                <h2>Journey Details</h2>

                <div class="stat">
                    <strong>ACTIVITY TYPE</strong>
                    <span id="detail-activity"></span>
                </div>

                <div class="stat">
                    <strong>JOURNEY DATE</strong>
                    <span id="detail-date"></span>
                </div>

                <div class="location-stat">
                    <strong>STARTING LOCATION</strong>
                    <span id="detail-start"></span>
                </div>

                <div class="location-stat">
                    <strong>ENDING LOCATION</strong>
                    <span id="detail-end"></span>
                </div>

                <div class="stat">
                    <strong>ROUTE RECORDING</strong>
                    <span id="route-status"></span>
                </div>

                <p>
                    Thank you for travelling with TravelMate.
                </p>

                <div class="footer">
                    Your Journey. Your Direction. · Page 4 of 4
                </div>

            </section>


            <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"><\/script>

            <script>

                const journey = ${safeDetails};
                const segments = ${safeSegments};

                const startPoint = ${safeStart};
                const endPoint = ${safeEnd};


                // DISPLAY JOURNEY INFORMATION

                document.getElementById("cover-activity").textContent =
                    journey.activity;

                document.getElementById("cover-date").textContent =
                    journey.date;

                document.getElementById("cover-distance").textContent =
                    journey.distance;

                document.getElementById("cover-duration").textContent =
                    journey.duration;

                document.getElementById("average-speed").textContent =
                    journey.averageSpeed;

                document.getElementById("maximum-speed").textContent =
                    journey.maxSpeed;

                document.getElementById("performance-distance").textContent =
                    journey.distance;

                document.getElementById("performance-duration").textContent =
                    journey.duration;

                document.getElementById("detail-activity").textContent =
                    journey.activity;

                document.getElementById("detail-date").textContent =
                    journey.date;

                document.getElementById("route-status").textContent =
                    segments.length
                        ? "GPS route recorded"
                        : "No GPS route available";


                // REVERSE GEOCODING

                function coordinateText(point) {

                    if (!point) return "Not available";

                    return Number(point[0]).toFixed(5) +
                        ", " +
                        Number(point[1]).toFixed(5);
                }


                async function findLocation(point) {

                    if (!point) {
                        return "Not available";
                    }

                    const coordinates = coordinateText(point);

                    try {

                        const url =
                            "https://nominatim.openstreetmap.org/reverse" +
                            "?format=jsonv2" +
                            "&lat=" + encodeURIComponent(point[0]) +
                            "&lon=" + encodeURIComponent(point[1]) +
                            "&zoom=16";

                        const response = await fetch(url, {
                            headers: {
                                "Accept": "application/json"
                            }
                        });

                        if (!response.ok) {
                            throw new Error("Location lookup failed");
                        }

                        const data = await response.json();

                        return data.display_name || coordinates;

                    } catch (error) {

                        console.warn("Location lookup unavailable:", error);

                        return coordinates;
                    }
                }


                async function loadLocations() {

                    const status =
                        document.getElementById("location-status");

                    status.textContent =
                        "Looking up starting and ending locations...";

                    const startLocation =
                        await findLocation(startPoint);

                    // Allow a short interval between requests.
                    await new Promise(resolve =>
                        setTimeout(resolve, 1100)
                    );

                    const endLocation =
                        await findLocation(endPoint);

                    document.getElementById("start-location").textContent =
                        startLocation;

                    document.getElementById("end-location").textContent =
                        endLocation;

                    document.getElementById("detail-start").textContent =
                        startLocation;

                    document.getElementById("detail-end").textContent =
                        endLocation;

                    status.textContent =
                        "Journey locations ready.";
                }


                loadLocations();


                // CREATE ROUTE MAP

                const map = L.map("report-map");

                L.tileLayer(
                    "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",
                    {
                        attribution: "&copy; OpenStreetMap contributors"
                    }
                ).addTo(map);


                const bounds = [];

                segments.forEach((segment, index) => {

                    L.polyline(segment, {

                        color: "#087FE5",
                        weight: 5

                    }).addTo(map);

                    segment.forEach(point => bounds.push(point));

                    if (index === 0 && segment.length) {

                        L.marker(segment[0])
                            .addTo(map)
                            .bindPopup("Journey Start");
                    }

                    if (
                        index === segments.length - 1 &&
                        segment.length
                    ) {

                        L.marker(segment[segment.length - 1])
                            .addTo(map)
                            .bindPopup("Journey Finish");
                    }
                });


                if (bounds.length) {

                    map.fitBounds(bounds, {
                        padding: [25, 25]
                    });

                } else {

                    map.setView([20, 0], 2);
                }


                setTimeout(() => {

                    map.invalidateSize();

                }, 500);

            <\/script>

        </body>

        </html>
    `);

    reportWindow.document.close();
}

// =========================================
// 26. SHARE JOURNEY PDF
// =========================================

function shareJourneyPDF(index) {

    const journey = journeyHistory[index];

    if (!journey) {

        alert("Journey record not found.");

        return;
    }

    const confirmShare = confirm(

        "First create your journey PDF. After saving it, you can share it through WhatsApp, AirDrop or email. Continue?"

    );

    if (!confirmShare) return;

    saveJourneyPDF(index);
}
