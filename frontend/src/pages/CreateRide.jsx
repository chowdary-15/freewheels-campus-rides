import React, { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext.jsx';
import LocationSearch from '../components/LocationSearch.jsx';
import CollegeLocationSearch from '../components/CollegeLocationSearch.jsx';
import * as api from '../services/api.js';
import { calculateCostPerSeat } from '../utils/FareCalculator.js';
import './CreateRide.css';

const COLLEGE_PRESETS = [
  { label: 'RV College of Engineering', lat: 12.9215, lng: 77.4958 },
  { label: 'BMS College of Engineering', lat: 12.9611, lng: 77.5908 },
  { label: 'PES University', lat: 12.9345, lng: 77.5366 },
  { label: 'MS Ramaiah Institute', lat: 13.0163, lng: 77.5770 },
  { label: 'Bangalore Institute of Technology', lat: 12.9539, lng: 77.6007 }
];

const CITY_PRESETS = [
  { label: 'Bangalore', lat: 12.9716, lng: 77.5946 },
  { label: 'Hyderabad', lat: 17.3850, lng: 78.4867 },
  { label: 'Delhi', lat: 28.6139, lng: 77.2090 },
  { label: 'Mumbai', lat: 19.0760, lng: 72.8777 },
  { label: 'Chennai', lat: 13.0827, lng: 80.2707 },
  { label: 'Kolkata', lat: 22.5726, lng: 88.3639 },
  { label: 'Pune', lat: 18.5204, lng: 73.8567 },
  { label: 'Jaipur', lat: 26.9124, lng: 75.7873 },
  { label: 'Lucknow', lat: 26.8467, lng: 80.9462 },
  { label: 'Indore', lat: 22.7196, lng: 75.8577 }
];

const pad = (n) => String(n).padStart(2, '0');
const localDate = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const localTime = (d = new Date()) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

const EMPTY = { 
  pickupLabel:'', 
  pickupLat:'', 
  pickupLng:'', 
  dropLabel:'', 
  dropLat:'', 
  dropLng:'', 
  date:'', 
  time:'', 
  seatsAvailable:3, 
  costPerSeat:0,
  vehicleType: 'car' // Default vehicle type
};

const VEHICLE_TYPES = [
  { value: 'motorcycle', label: '🏍 Bike', capacity: 1 },
  { value: 'car', label: '🚗 Car', capacity: 3 },
  { value: 'suv', label: '🚙 SUV', capacity: 4 },
  { value: 'xuv', label: '🚐 XUV', capacity: 6 }
];

// Location config based on pickup type selection
const getLocationConfig = (pickupType) => {
  if (pickupType === 'college') {
    return {
      pickupIsCollege: true,
      dropIsCollege: false,
      dropExcludeColleges: true,
      message: "College pickup: Drop locations limited to general areas"
    };
  } else if (pickupType === 'home') {
    return {
      pickupIsCollege: false,
      dropIsCollege: true,
      dropExcludeColleges: false,
      message: "Home pickup: Drop locations limited to colleges"
    };
  }
  
  // Default case
  return {
    pickupIsCollege: false,
    dropIsCollege: false,
    dropExcludeColleges: false,
    message: ""
  };
};

export default function CreateRide({ navigate }) {
  const { user } = useAuth();
  const [form,    setForm]    = useState(EMPTY);
  const [error,   setError]   = useState('');
  const [loading, setLoading] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [success, setSuccess] = useState(null);
  const [pickupType, setPickupType] = useState('');
  const [scheduleType, setScheduleType] = useState(''); // 'now' or 'later'
  const [repeat, setRepeat] = useState('none');          // none | daily | weekdays | weekly
  const [repeatCount, setRepeatCount] = useState(5);
  const [locationConfig, setLocationConfig] = useState(getLocationConfig(''));

  // Update location config when pickup type changes
  useEffect(() => {
    setLocationConfig(getLocationConfig(pickupType));
  }, [pickupType]);

  // When "Book Now" is selected, auto-fill current date and time
  useEffect(() => {
    if (scheduleType === 'now') {
      const now = new Date();
      const date = localDate(now);
      const time = localTime(now);
      setForm(f => ({ ...f, date, time }));
    } else if (scheduleType === 'later') {
      setForm(f => ({ ...f, date: '', time: '' }));
    }
  }, [scheduleType]);

  const isProvider = user?.role === 'provider' || user?.role === 'both';
  if (!isProvider) {
    return (
      <div className="narrow-wrap fade-up text-center" style={{paddingTop:80}}>
        <div style={{fontSize:64}}>¡Ï</div>
        <h2 className="heading mt-20" style={{fontSize:28, marginBottom:4}}>Access Denied</h2>
        <p className="text-muted mt-8">Only providers can create rides.</p>
        <button className="btn btn-primary btn-lg mt-32" onClick={() => navigate('dashboard')}>
          Back to Dashboard
        </button>
      </div>
    );
  }

  const set = k => e => setForm(f => ({ ...f, [k]: e.target.value }));

  const applyPreset = (which, p) => {
    if (which === 'pickup') {
      setForm(f => ({ ...f, pickupLabel: p.label, pickupLat: p.lat.toString(), pickupLng: p.lng.toString() }));
    } else {
      setForm(f => ({ ...f, dropLabel: p.label, dropLat: p.lat.toString(), dropLng: p.lng.toString() }));
    }
  };

  const submit = async e => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      // "Ride now" uses the moment of submission (the form may have been open for a while).
      const submittedAt = new Date();
      const rideDate = scheduleType === 'now' ? localDate(submittedAt) : form.date;
      const rideTime = scheduleType === 'now' ? localTime(submittedAt) : form.time;

      const validate = () => {
        if (!form.pickupLat || !form.pickupLng) return 'Set pickup coordinates';
        if (!form.dropLat   || !form.dropLng)   return 'Set drop coordinates';
        if (form.pickupLat === form.dropLat && form.pickupLng === form.dropLng) return 'Pickup and drop location cannot be the same';
        if (!form.date) return 'Date is required';
        if (!form.time) return 'Time is required';
        // Only check future date for scheduled rides, not "now"
        if (scheduleType === 'later' && new Date(`${form.date}T${form.time}`) < new Date()) return 'Date/time must be in the future';
        if (!pickupType) return 'Please select College or Home pickup type';
        return null;
      };
      const validationError = validate();
      if (validationError) {
        setError(validationError);
        setLoading(false);
        return;
      }
      const ride = await api.createRide({
        pickup: {
          coordinates: [parseFloat(form.pickupLng), parseFloat(form.pickupLat)],
          address:     form.pickupLabel,
        },
        drop: {
          coordinates: [parseFloat(form.dropLng), parseFloat(form.dropLat)],
          address:     form.dropLabel,
        },
        date: new Date(`${rideDate}T${rideTime}`).toISOString(),
        time: rideTime,
        seatsAvailable: form.vehicleType === 'motorcycle' ? 1 : Number(form.seatsAvailable),
        costPerSeat: calculateCostPerSeat(
          parseFloat(form.pickupLat),
          parseFloat(form.pickupLng),
          parseFloat(form.dropLat),
          parseFloat(form.dropLng),
          form.vehicleType
        ),
        ...(repeat !== 'none' ? {
          isRecurring: true,
          recurringPattern: { frequency: repeat, occurrences: Math.min(30, Math.max(2, Number(repeatCount) || 5)) },
        } : {}),
      });
      setSuccess(ride);
    } catch (err) {
      setError(err.message || 'Failed to create ride');
    } finally {
      setLoading(false);
    }
  };

  if (success) return (
    <div className="narrow-wrap fade-up text-center" style={{paddingTop:80}}>
      <div style={{fontSize:64}}>🎉</div>
      <h2 className="heading mt-20" style={{fontSize:28}}>Ride Posted!</h2>
      <p className="text-muted mt-8">Your ride is live. Seekers near your pickup can now find and book it.</p>
      <div className="flex-center gap-12 mt-32">
        <button className="btn btn-primary btn-lg" onClick={() => navigate('provider-bookings')}>
          View Requests
        </button>
        <button className="btn btn-secondary" onClick={() => { setSuccess(null); setForm(EMPTY); }}>
          Post Another
        </button>
      </div>
    </div>
  );

  const calculatedCost = calculateCostPerSeat(
    parseFloat(form.pickupLat),
    parseFloat(form.pickupLng),
    parseFloat(form.dropLat),
    parseFloat(form.dropLng),
    form.vehicleType
  );
  const maxEarnings = form.seatsAvailable * calculatedCost;

  return (
    <div className="narrow-wrap fade-up">
      <p className="eyebrow mb-16">Provider</p>
      <h1 className="heading mb-8" style={{fontSize:30}}>Offer a Ride</h1>
      <p className="text-muted mb-28 text-sm">Set your route. Seekers near your pickup will find your ride.</p>

      <form onSubmit={submit}>
        {locationConfig.message && (
          <div className="alert alert-info mb-20">
            ℹ️ {locationConfig.message}
          </div>
        )}

        {/* ── Pickup Type Selection ── */}
        <div className="field mb-32">
          <label>Where are you picking up from? *</label>
          <div className="pickup-type-grid">
            <button
              type="button"
              className={`pickup-type-btn ${pickupType === 'college' ? 'selected' : ''}`}
              onClick={() => setPickupType('college')}
            >
              <span className="icon">🏫</span>
              <span className="text">College</span>
            </button>
            <button
              type="button"
              className={`pickup-type-btn ${pickupType === 'home' ? 'selected' : ''}`}
              onClick={() => setPickupType('home')}
            >
              <span className="icon">🏠</span>
              <span className="text">Home</span>
            </button>
          </div>
        </div>

        {/* ── Pickup ── */}
        <div className="loc-section">
          <div className="ls-head">
            <span className="ls-dot green" /><span className="ls-label">Pickup Point</span>
          </div>
          <div className="field">
            <label>Pickup Location *</label>
            {locationConfig.pickupIsCollege ? (
              <CollegeLocationSearch
                key="pickup-college"
                value={form.pickupLabel}
                onChange={(label, lat, lng) => setForm(f => ({ ...f, pickupLabel: label, pickupLat: lat.toString(), pickupLng: lng.toString() }))}
                placeholder="Search for college pickup..."
                className="mb-12"
              />
            ) : (
              <LocationSearch
                key="pickup-location"
                onChange={(label, lat, lng) => setForm(f => ({ ...f, pickupLabel: label, pickupLat: lat.toString(), pickupLng: lng.toString() }))}
                placeholder="Search for pickup location..."
                className="mb-12"
              />
            )}
          </div>
        </div>

        {/* ── Drop ── */}
        <div className="loc-section">
          <div className="ls-head">
            <span className="ls-dot red" /><span className="ls-label">Drop Point</span>
          </div>
          <div className="field">
            <label>Drop Location *</label>
            {locationConfig.dropIsCollege ? (
              <CollegeLocationSearch
                key="drop-college"
                value={form.dropLabel}
                onChange={(label, lat, lng) => setForm(f => ({ ...f, dropLabel: label, dropLat: lat.toString(), dropLng: lng.toString() }))}
                placeholder="Search for college drop..."
                className="mb-12"
              />
            ) : (
              <LocationSearch
                key="drop-location"
                onChange={(label, lat, lng) => setForm(f => ({ ...f, dropLabel: label, dropLat: lat.toString(), dropLng: lng.toString() }))}
                placeholder="Search for drop location..."
                className="mb-12"
              />
            )}
          </div>
        </div>

        {/* ── Schedule Type ── */}
        <div className="field mb-24">
          <label>When is the ride? *</label>
          <div className="pickup-type-grid">
            <button
              type="button"
              className={`pickup-type-btn ${scheduleType === 'now' ? 'selected' : ''}`}
              onClick={() => setScheduleType('now')}
            >
              <span className="icon">⚡</span>
              <span className="text">Ride Now</span>
            </button>
            <button
              type="button"
              className={`pickup-type-btn ${scheduleType === 'later' ? 'selected' : ''}`}
              onClick={() => setScheduleType('later')}
            >
              <span className="icon">📅</span>
              <span className="text">Schedule Later</span>
            </button>
          </div>
        </div>

        {/* ── Date / Time — only shown for scheduled rides ── */}
        {scheduleType === 'later' && (
          <div style={{display:'grid', gridTemplateColumns:'1fr 1fr', gap:12}} className="mb-20">
            <div className="field" style={{marginBottom:0}}>
              <label>Date ✶</label>
              <input className="input" type="date" min={localDate()} value={form.date} onChange={set('date')} required />
            </div>
            <div className="field" style={{marginBottom:0}}>
              <label>Time ✶</label>
              <input className="input" type="time" value={form.time} onChange={set('time')} required />
            </div>
          </div>
        )}

        {/* ── Ride Now: show auto-detected date & time as read-only ── */}
        {scheduleType === 'now' && (
          <div style={{display:'grid', gridTemplateColumns:'1fr 1fr', gap:12}} className="mb-20">
            <div className="field" style={{marginBottom:0}}>
              <label>📅 Date</label>
              <div className="input" style={{background:'rgba(255,255,255,0.04)', color:'rgba(255,255,255,0.5)', cursor:'default'}}>
                {form.date ? new Date(form.date).toLocaleDateString('en-IN', {day:'numeric', month:'short', year:'numeric'}) : '—'}
              </div>
            </div>
            <div className="field" style={{marginBottom:0}}>
              <label>🕐 Time</label>
              <div className="input" style={{background:'rgba(255,255,255,0.04)', color:'rgba(255,255,255,0.5)', cursor:'default'}}>
                {form.time || '—'}
              </div>
            </div>
          </div>
        )}

        {/* ── Vehicle Type ── */}
        <div className="field mb-20">
          <label>Vehicle Type ✶</label>
          <div className="vehicle-type-grid">
            {VEHICLE_TYPES.map(vehicle => {
              const labelParts = vehicle.label.split(' ');
              const icon = labelParts[0];
              const name = labelParts.slice(1).join(' ');
              return (
                <div
                  key={vehicle.value}
                  className={`vehicle-type-card ${form.vehicleType === vehicle.value ? 'selected' : ''}`}
                  onClick={() => setForm(f => ({ ...f, vehicleType: vehicle.value, seatsAvailable: vehicle.capacity }))}
                >
                  <div className="vehicle-icon">{icon}</div>
                  <div className="vehicle-name">{name}</div>
                  <div className="vehicle-capacity">
                    Max {vehicle.capacity} seat{vehicle.capacity > 1 ? 's' : ''}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* ── Repeat (recurring rides) ── */}
        <div className="field mb-20">
          <label>🔁 Repeat this ride</label>
          <div style={{display:'grid', gridTemplateColumns: repeat === 'none' ? '1fr' : '2fr 1fr', gap:12}}>
            <select className="input" value={repeat} onChange={e => setRepeat(e.target.value)}>
              <option value="none">Does not repeat</option>
              <option value="daily">Every day</option>
              <option value="weekdays">Weekdays (Mon–Fri)</option>
              <option value="weekly">Weekly (same day)</option>
            </select>
            {repeat !== 'none' && (
              <input className="input" type="number" min="2" max="30" value={repeatCount}
                     onChange={e => setRepeatCount(e.target.value)} aria-label="Number of rides" />
            )}
          </div>
          {repeat !== 'none' && <small className="text-muted text-sm">Creates {Math.min(30, Math.max(2, Number(repeatCount) || 5))} rides in total, starting from the date above.</small>}
        </div>

        {/* ── Auto Calculated Cost ── */}
        <div className="field mb-20">
          <label>Auto-Calculated Cost per Seat (₹)</label>
          <div className="cost-display">
            <div className="cost-amount">₹{calculatedCost}</div>
            <div className="cost-info">
              {calculatedCost > 0 ? (
                <span className="text-muted text-sm">Based on distance and vehicle type</span>
              ) : (
                <span className="text-muted text-sm">Set pickup and drop locations to calculate cost</span>
              )}
            </div>
          </div>
        </div>

        {/* ── Earnings preview ── */}
        {maxEarnings > 0 && (
          <div className="earn-card mb-20">
            <div>
              <div className="earn-label">Max earnings if fully booked</div>
              <div className="earn-formula text-dim text-xs">{form.seatsAvailable} seat{form.seatsAvailable>1?'s':''} × ₹{calculatedCost}</div>
            </div>
            <div className="earn-amount">₹{maxEarnings}</div>
          </div>
        )}

        {/* ── Error shown near submit button ── */}
        {error && <div className="alert alert-error mb-12">{error}</div>}

        <button type="submit" className={`btn btn-primary btn-lg btn-full ${loading ? 'btn-loading' : ''}`} disabled={loading}>
          {!loading && '🚗 Post Ride'}
        </button>
      </form>
    </div>
  );
}