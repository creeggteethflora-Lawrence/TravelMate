const CACHE_NAME = "travelmate-v1";

const APP_FILES = [
    "./",
    "./index.html",
    "./style.css",
    "./app.js",
    "./manifest.json",
    "./icon.png"
];

// Install and cache TravelMate files
self.addEventListener("install", function (event) {
    event.waitUntil(
        caches.open(CACHE_NAME).then(function (cache) {
            return cache.addAll(APP_FILES);
        })
    );

    self.skipWaiting();
});

// Remove older TravelMate caches
self.addEventListener("activate", function (event) {
    event.waitUntil(
        caches.keys().then(function (cacheNames) {
            return Promise.all(
                cacheNames
                    .filter(function (name) {
                        return name.startsWith("travelmate-") &&
                               name !== CACHE_NAME;
                    })
                    .map(function (name) {
                        return caches.delete(name);
                    })
            );
        })
    );

    self.clients.claim();
});

// Handle requests
self.addEventListener("fetch", function (event) {

    if (event.request.method !== "GET") {
        return;
    }

    const requestURL = new URL(event.request.url);

    if (requestURL.origin !== self.location.origin) {
        return;
    }

    // Load the app page from the network first
    if (event.request.mode === "navigate") {

        event.respondWith(
            fetch(event.request).catch(function () {
                return caches.match(
                    new URL("./index.html", self.registration.scope).href
                );
            })
        );

        return;
    }

    // Load cached application files first
    event.respondWith(
        caches.match(event.request).then(function (cachedResponse) {

            if (cachedResponse) {
                return cachedResponse;
            }

            return fetch(event.request).then(function (response) {

                if (response && response.ok) {
                    const responseCopy = response.clone();

                    caches.open(CACHE_NAME).then(function (cache) {
                        cache.put(event.request, responseCopy);
                    });
                }

                return response;
            });
        })
    );

});