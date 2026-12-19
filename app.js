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


function deleteJourney(index) {

    if (!confirm("Delete this journey?")) return;

    journeyHistory.splice(index, 1);

    saveJourneyHistory();

    displayJourneyHistory();
}


function clearAllHistory() {

    if (!confirm(
        "Are you sure you want to delete all journey history?"
    )) return;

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

    // Keep track of every line created during this journey.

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

    // Stationary detection: a short period with very little
    // measured movement is treated as a stop.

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

    // Add moving time once per GPS interval, not once per
    // repeated calculation of the same rolling window.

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

    // Smooth speed without making stopping excessively slow.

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

    // Update the location marker.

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

            // FOLLOW ME.

            map.panTo(
                currentPosition,
                {
                    animate: false
                }
            );
        }
    }

    if (!journeyActive || journeyPaused) return;

    // Poor-quality GPS fixes are not used for journey data.

    if (
        !Number.isFinite(accuracy) ||
        accuracy > 25
    ) {

        // Do not connect a future point to an old position.

        breakRouteSegment();

        speedSamples = [];

        stationarySince = null;

        lastSpeedCalculationTime = 0;

        return;
    }

    lastGpsUpdateTime = now;

    // Route and distance have their own position filtering.

    recordRoutePosition(
        latitude,
        longitude,
        accuracy,
        now
    );

    // Independent speed calculation.

    calculateFilteredSpeed(
        latitude,
        longitude,
        accuracy,
        now
    );

    // Estimate direction using the recent GPS samples.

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

    // Clear stale speed after a short GPS interruption.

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

    // Preserve the completed trail on the map,
    // but keep track of its layers for the next journey.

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

            // Preserve the existing trail.
            // Never connect route points across a pause.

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
