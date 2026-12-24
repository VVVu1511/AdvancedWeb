// One profile (GET /profile): current member's profile with interests and visited places.
// Public: no sign-in required for viewing, sign-in required for changes.

const $ = (selector) => document.querySelector(selector);
const status = $('#profile-status');

function fail(message) {
  status.textContent = message;
  status.className = 'alert alert-danger';
}

function renderProfile(profile) {
  document.title = `${profile.name || 'Profile'} | AI Travel Planner`;
  $('#profile-meta').textContent = `${profile.interests.length} interests`;
  $('#profile-name').textContent = profile.name || 'My profile';

  const interestsList = $('#profile-interests');
  interestsList.innerHTML = '';
  for (const interest of profile.interests) {
    const tag = document.createElement('li');
    tag.textContent = interest.replaceAll('_', ' ');
    interestsList.append(tag);
  }

  const visitedList = $('#profile-visited');
  visitedList.innerHTML = '';
  for (const placeId of profile.visitedPlaceIds) {
    const item = document.createElement('li');
    item.textContent = `Place ${placeId}`;
    visitedList.append(item);
  }
}

async function load() {
  try {
    const response = await fetch('/profile');
    if (response.status === 401) {
      status.textContent = 'Sign in to view your profile.';
      status.className = 'alert alert-info';
      $('#profile').hidden = true;
      return;
    }
    if (response.status === 404) {
      fail('No profile found. Your profile may not be initialized yet.');
      return;
    }
    if (!response.ok) {
      fail('Profile could not be loaded. Try again.');
      return;
    }
    const profile = await response.json();
    renderProfile(profile);
    status.hidden = true;
    $('#profile').hidden = false;
  } catch (error) {
    fail('The server could not be reached. Try again.');
  }
}

load();