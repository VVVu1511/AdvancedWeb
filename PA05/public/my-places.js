// One my-places (GET /my-places): current member's visited places and interests.
// Public: no sign-in required for viewing.

const $ = (selector) => document.querySelector(selector);
const status = $('#my-places-status');

function fail(message) {
  status.textContent = message;
  status.className = 'alert alert-danger';
}

function renderMyPlaces(places) {
  document.title = `${places.interests.length} interests | AI Travel Planner`;
  $('#my-places-meta').textContent = `${places.interests.length} interests`;
  $('#my-places-name').textContent = 'My places';

  const interestsList = $('#my-places-interests');
  interestsList.innerHTML = '';
  for (const interest of places.interests) {
    const tag = document.createElement('li');
    tag.textContent = interest.replaceAll('_', ' ');
    interestsList.append(tag);
  }

  const visitedList = $('#my-places-list');
  visitedList.innerHTML = '';
  for (const placeId of places.visitedPlaceIds) {
    const item = document.createElement('li');
    item.textContent = `Place ${placeId}`;
    visitedList.append(item);
  }
}

async function load() {
  try {
    const response = await fetch('/my-places');
    if (response.status === 401) {
      status.textContent = 'Sign in to view your places.';
      status.className = 'alert alert-info';
      $('#my-places').hidden = true;
      return;
    }
    if (response.status === 404) {
      fail('No places found. Your places may not be initialized yet.');
      return;
    }
    if (!response.ok) {
      fail('Places could not be loaded. Try again.');
      return;
    }
    const places = await response.json();
    renderMyPlaces(places);
    status.hidden = true;
    $('#my-places').hidden = false;
  } catch (error) {
    fail('The server could not be reached. Try again.');
  }
}

load();