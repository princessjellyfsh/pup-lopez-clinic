// Security check: Kick out anyone not logged in as a Student
const user = JSON.parse(localStorage.getItem('clinicUser'));
if (!user || user.role !== 'Student') {
    window.location.href = 'index.html';
}

document.getElementById('studentNameLabel').textContent = user.name;
document.getElementById('welcomeName').textContent = user.name.split(' ')[0];

document.getElementById('logoutBtn').onclick = () => {
    localStorage.removeItem('clinicUser');
    window.location.href = 'index.html';
};

// Sidebar Screen Switcher
function switchTab(sectionId) {
    document.querySelectorAll('main section').forEach(sec => sec.classList.add('hidden'));
    document.querySelectorAll('.nav-btn').forEach(btn => btn.classList.remove('active'));
    document.getElementById(sectionId).classList.remove('hidden');
    document.querySelector(`.nav-btn[data-target="${sectionId}"]`).classList.add('active');
}

document.querySelectorAll('.nav-btn').forEach(btn => {
    btn.onclick = () => switchTab(btn.dataset.target);
});

// Global State
let allSchedules = [];
let allStudentAppts = [];
let unifiedRecords = [];
let currentApptFilter = 'Upcoming';
let stuCalDate = new Date();
let chosenBookingDate = '';

// Load Staff Schedules
async function loadSchedules() {
    const res = await fetch('/api/staff-schedules');
    allSchedules = await res.json();

    const staffSelect = document.getElementById('staffSelect');
    const seenStaff = new Set();
    staffSelect.innerHTML = '<option value="">-- Select Clinic Staff --</option>';

    allSchedules.forEach(s => {
        if (!seenStaff.has(s.admin_id)) {
            seenStaff.add(s.admin_id);
            staffSelect.innerHTML += `<option value="${s.admin_id}" data-role="${s.admin_role}">${s.admin_role}: ${s.admin_firstname} ${s.admin_lastname}</option>`;
        }
    });

    renderStudentCalendar();
}

// Populate Service options dynamically based on whether Nurse or Dentist is selected
document.getElementById('staffSelect').onchange = (e) => {
    const selectedOpt = e.target.options[e.target.selectedIndex];
    const role = selectedOpt ? selectedOpt.dataset.role : '';
    const serviceSelect = document.getElementById('serviceType');

    if (role === 'Nurse') {
        serviceSelect.disabled = false;
        serviceSelect.innerHTML = `
            <option value="">-- Select Medical Service --</option>
            <option value="General Consultation">General Consultation</option>
            <option value="Blood Pressure Check">Blood Pressure Check</option>
            <option value="BMI / Height & Weight Check">BMI / Height & Weight Check</option>
            <option value="First Aid / Injury Care">First Aid / Injury Care</option>
        `;
    } else if (role === 'Dentist') {
        serviceSelect.disabled = false;
        serviceSelect.innerHTML = `
            <option value="">-- Select Dental Service --</option>
            <option value="Dental Cleaning">Dental Cleaning</option>
            <option value="Tooth Extraction">Tooth Extraction</option>
        `;
    } else {
        serviceSelect.disabled = true;
        serviceSelect.innerHTML = '<option value="">-- Select Clinic Staff First --</option>';
    }

    resetDateSelection();
    renderStudentCalendar();
};

function resetDateSelection() {
    chosenBookingDate = '';
    document.getElementById('apptDate').value = '';
    document.getElementById('timeSlotsContainer').classList.add('hidden');
    document.getElementById('timeSlotsGrid').innerHTML = '';
}

// Render Interactive Student Calendar
function renderStudentCalendar() {
    const year = stuCalDate.getFullYear();
    const month = stuCalDate.getMonth();
    const monthNames = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    document.getElementById('stuCalTitle').textContent = `${monthNames[month]} ${year}`;

    const selectedAdminId = Number(document.getElementById('staffSelect').value);
    const todayStr = new Date().toLocaleDateString('en-CA');

    const firstDay = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const grid = document.getElementById('stuCalendarGrid');
    grid.innerHTML = '';

    for (let i = 0; i < firstDay; i++) {
        grid.innerHTML += `<div class="cal-cell empty"></div>`;
    }

    // Option A: Require selecting a Nurse or Dentist in Step 1 first
    if (!selectedAdminId) {
        for (let day = 1; day <= daysInMonth; day++) {
            grid.innerHTML += `<div class="cal-cell disabled" title="Select a Nurse or Dentist in Step 1 first"><span class="cal-num">${day}</span><span class="cal-tag">Select staff</span></div>`;
        }
        return;
    }

    for (let day = 1; day <= daysInMonth; day++) {
        const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
        const dayScheds = allSchedules.filter(s => s.schedule_date === dateStr && s.admin_id === selectedAdminId);

        const availShift = dayScheds.find(s => s.schedule_type === 'Available');
        const unavailBlocks = dayScheds.filter(s => s.schedule_type === 'Unavailable');

        // Only mark the entire day Unavailable if a block covers the whole shift (or no shift exists)
        const isFullDayBlocked = unavailBlocks.some(u =>
            !availShift || (u.start_time <= availShift.start_time && u.end_time >= availShift.end_time)
        );

        if (dateStr < todayStr) {
            grid.innerHTML += `<div class="cal-cell disabled" title="Past date"><span class="cal-num">${day}</span><span class="cal-tag">Past</span></div>`;
        } else if (isFullDayBlocked) {
            const reasonNote = unavailBlocks[0]?.reason ? `Unavailable: ${unavailBlocks[0].reason}` : 'Staff unavailable on this day';
            grid.innerHTML += `<div class="cal-cell disabled" title="${reasonNote}"><span class="cal-num">${day}</span><span class="cal-tag" style="color:#721c24;">Unavailable</span></div>`;
        } else if (availShift) {
            const isSelected = dateStr === chosenBookingDate ? 'selected' : '';
            grid.innerHTML += `
                <div class="cal-cell available ${isSelected}" title="Click to view open time slots on ${dateStr}" onclick="pickBookingDate('${dateStr}', ${availShift.admin_id})">
                    <span class="cal-num">${day}</span>
                    <span class="cal-tag" style="color:#155724;">Available</span>
                </div>
            `;
        } else {
            grid.innerHTML += `<div class="cal-cell disabled" title="No shift on this day"><span class="cal-num">${day}</span><span class="cal-tag">No shift</span></div>`;
        }
    }
}


// Click an Available Date -> Fetch Open 1-Hour Time Slots
window.pickBookingDate = async (dateStr, adminId) => {
    chosenBookingDate = dateStr;
    document.getElementById('apptDate').value = dateStr;
    const staffSelect = document.getElementById('staffSelect');
    staffSelect.value = adminId;

    // Unlock Step 2 (Service Type) automatically based on the selected staff member's role!
    const selectedOpt = staffSelect.options[staffSelect.selectedIndex];
    const role = selectedOpt ? selectedOpt.dataset.role : '';
    const serviceSelect = document.getElementById('serviceType');

    if (role === 'Nurse') {
        serviceSelect.disabled = false;
        serviceSelect.innerHTML = `
            <option value="">-- Select Medical Service --</option>
            <option value="General Consultation">General Consultation</option>
            <option value="Blood Pressure Check">Blood Pressure Check</option>
            <option value="BMI / Height & Weight Check">BMI / Height & Weight Check</option>
            <option value="First Aid / Injury Care">First Aid / Injury Care</option>
        `;
    } else if (role === 'Dentist') {
        serviceSelect.disabled = false;
        serviceSelect.innerHTML = `
            <option value="">-- Select Dental Service --</option>
            <option value="Dental Cleaning">Dental Cleaning</option>
            <option value="Tooth Extraction">Tooth Extraction</option>
        `;
    }

    renderStudentCalendar();

    const slotsRes = await fetch(`/api/available-slots?admin_id=${adminId}&date=${dateStr}`);
    const slots = await slotsRes.json();

    const container = document.getElementById('timeSlotsContainer');
    const grid = document.getElementById('timeSlotsGrid');
    container.classList.remove('hidden');
    grid.innerHTML = slots.length ? '' : '<p style="font-size:0.85rem; color:#777;">No open slots left.</p>';

    slots.forEach(s => {
        if (s.available) {
            grid.innerHTML += `<button type="button" class="slot-btn" onclick="selectTimeSlot('${s.start_time}', '${s.end_time}', this)">${s.start_time} - ${s.end_time}</button>`;
        } else {
            grid.innerHTML += `<button type="button" class="slot-btn taken" disabled title="Already booked or blocked">${s.start_time} - ${s.end_time} (Full)</button>`;
        }
    });
};


window.selectTimeSlot = (startStr, endStr, btnEl) => {
    document.querySelectorAll('.slot-btn').forEach(b => b.classList.remove('active'));
    btnEl.classList.add('active');
    document.getElementById('startTime').value = startStr;
    document.getElementById('endTime').value = endStr;
};

document.getElementById('stuPrevMonthBtn').onclick = () => { stuCalDate.setMonth(stuCalDate.getMonth() - 1); renderStudentCalendar(); };
document.getElementById('stuNextMonthBtn').onclick = () => { stuCalDate.setMonth(stuCalDate.getMonth() + 1); renderStudentCalendar(); };

// Load Student Appointments & Unified Health Records
async function loadStudentRecords() {
    const res = await fetch(`/api/student-records/${user.id}`);
    const data = await res.json();

    allStudentAppts = data.appointments;
    const todayStr = new Date().toLocaleDateString('en-CA');

    // Overview Counters
    const upcomingList = allStudentAppts.filter(a => a.status !== 'Cancelled' && a.status !== 'Completed' && a.formatted_date >= todayStr);
    const completedList = allStudentAppts.filter(a => a.status === 'Completed');

    document.getElementById('stuStatUpcoming').textContent = upcomingList.length;
    document.getElementById('stuStatCompleted').textContent = completedList.length;
    document.getElementById('stuStatNextDate').textContent = upcomingList.length ? `${upcomingList[upcomingList.length - 1].formatted_date}` : 'None';

    // Overview Upcoming Table
    const ovApptBody = document.getElementById('overviewApptBody');
    ovApptBody.innerHTML = upcomingList.length ? '' : '<tr><td colspan="3">No upcoming appointments.</td></tr>';
    upcomingList.slice(0, 4).forEach(a => {
        ovApptBody.innerHTML += `<tr><td>${a.formatted_date} (${a.start_time.slice(0, 5)})</td><td>${a.service_type}</td><td><span class="status-pill status-${a.status}">${a.status}</span></td></tr>`;
    });

    // Combine Medical & Dental into One Chronological List
    // Combine Medical & Dental into One Chronological List
    const medFormatted = data.medical.map(m => {
        const vitals = [];
        if (m.blood_pressure) vitals.push(`BP: ${m.blood_pressure}`);
        if (m.temperature) vitals.push(`Temp: ${m.temperature}`);
        if (m.pulse_rate) vitals.push(`Pulse: ${m.pulse_rate}`);
        if (m.height_cm) vitals.push(`Height: ${m.height_cm}`);
        if (m.weight_kg) vitals.push(`Weight: ${m.weight_kg}`);
        const h = parseFloat(m.height_cm), w = parseFloat(m.weight_kg);
        if (h > 0 && w > 0) {
            const bmi = (w / ((h / 100) ** 2)).toFixed(1);
            vitals.push(`BMI: ${bmi}`);
        }
        return {
            date: m.formatted_date,
            dept: 'Medical',
            procedure: m.consultation_type || 'General Consultation',
            findings: `${vitals.length ? `[${vitals.join(', ')}] ` : ''}${m.diagnosis_notes || '-'}`,
            followup: `Meds: ${m.medication_given || 'None'}`
        };
    });


    const reminderBox = document.getElementById('cleaningReminder');
    const denFormatted = data.dental.map(d => {
        if (d.formatted_due) {
            reminderBox.classList.remove('hidden');
            reminderBox.textContent = `Dental Reminder: Your recommended 6-month dental cleaning follow-up is due on ${d.formatted_due}.`;
        }
        return {
            date: d.formatted_date,
            dept: 'Dental',
            procedure: `${d.procedure_type}${d.tooth_number ? ` (Tooth #${d.tooth_number})` : ''}`,
            findings: d.dental_notes || '-',
            followup: `Meds: ${d.medication_given || 'None'}${d.formatted_due ? ` | Next Cleaning: ${d.formatted_due}` : ''}`
        };
    });

    unifiedRecords = [...medFormatted, ...denFormatted].sort((a, b) => b.date.localeCompare(a.date));

    // Overview Recent Visits Table
    const ovVisitsBody = document.getElementById('overviewVisitsBody');
    ovVisitsBody.innerHTML = unifiedRecords.length ? '' : '<tr><td colspan="3">No clinic visits yet.</td></tr>';
    unifiedRecords.slice(0, 4).forEach(r => {
        ovVisitsBody.innerHTML += `<tr><td>${r.date}</td><td>${r.dept}</td><td>${r.procedure}</td></tr>`;
    });

    renderMyAppointmentsTable();
    renderUnifiedHealthTable();
}

// Sub-Tab Filter for My Appointments (Upcoming / Past / Cancelled)
window.filterStudentAppts = (tabName, btnEl) => {
    currentApptFilter = tabName;
    document.querySelectorAll('.sub-tab-btn').forEach(b => b.classList.remove('active'));
    btnEl.classList.add('active');
    renderMyAppointmentsTable();
};

function renderMyAppointmentsTable() {
    const todayStr = new Date().toLocaleDateString('en-CA');
    let filtered = [];

    if (currentApptFilter === 'Upcoming') {
        filtered = allStudentAppts.filter(a => a.status !== 'Cancelled' && a.status !== 'Completed' && a.formatted_date >= todayStr);
    } else if (currentApptFilter === 'Past') {
        filtered = allStudentAppts.filter(a => a.status === 'Completed' || (a.status !== 'Cancelled' && a.formatted_date < todayStr));
    } else {
        filtered = allStudentAppts.filter(a => a.status === 'Cancelled');
    }

    const tbody = document.getElementById('apptTableBody');
    tbody.innerHTML = filtered.length ? '' : `<tr><td colspan="7">No ${currentApptFilter.toLowerCase()} appointments.</td></tr>`;

    filtered.forEach(a => {
        const cancelBtn = currentApptFilter === 'Upcoming'
            ? `<button class="btn-sm btn-red" onclick="cancelStudentAppt(${a.appointment_id})">Cancel</button>` : '-';

        // Show Clinic Staff Requirement Note prominently if present, plus student's booking note
        let notesDisplay = '-';
        if (a.requirement_notes && a.booking_notes) {
            notesDisplay = `<strong style="color:#800000;">Clinic Note: ${a.requirement_notes}</strong><br><small>My Note: ${a.booking_notes}</small>`;
        } else if (a.requirement_notes) {
            notesDisplay = `<strong style="color:#800000;">Clinic Note: ${a.requirement_notes}</strong>`;
        } else if (a.booking_notes) {
            notesDisplay = a.booking_notes;
        }

        tbody.innerHTML += `
            <tr>
                <td>${a.formatted_date}</td>
                <td>${a.start_time.slice(0, 5)} - ${a.end_time.slice(0, 5)}</td>
                <td>${a.service_type}</td>
                <td>${a.admin_role} ${a.admin_lastname}</td>
                <td><strong>${a.status}</strong></td>
                <td>${notesDisplay}</td>
                <td>${cancelBtn}</td>
            </tr>
        `;
    });

}

window.cancelStudentAppt = async (apptId) => {
    if (!confirm('Are you sure you want to cancel this appointment?')) return;
    await fetch(`/api/student-appointments/${apptId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'Cancelled' })
    });
    loadStudentRecords();
};

// Render Unified Health Records with Search & Department Filters
function renderUnifiedHealthTable() {
    const query = document.getElementById('healthSearchInput').value.toLowerCase();
    const dept = document.getElementById('healthDeptFilter').value;

    const filtered = unifiedRecords.filter(r => {
        const matchesDept = dept === 'All' || r.dept === dept;
        const matchesText = r.procedure.toLowerCase().includes(query) || r.findings.toLowerCase().includes(query) || r.followup.toLowerCase().includes(query);
        return matchesDept && matchesText;
    });

    const tbody = document.getElementById('unifiedHealthBody');
    tbody.innerHTML = filtered.length ? '' : '<tr><td colspan="5">No matching health records found.</td></tr>';

    filtered.forEach(r => {
        tbody.innerHTML += `
            <tr>
                <td>${r.date}</td>
                <td><strong>${r.dept}</strong></td>
                <td>${r.procedure}</td>
                <td>${r.findings}</td>
                <td>${r.followup}</td>
            </tr>
        `;
    });
}

document.getElementById('healthSearchInput').oninput = renderUnifiedHealthTable;
document.getElementById('healthDeptFilter').onchange = renderUnifiedHealthTable;

// Submit Booking Form
document.getElementById('bookingForm').onsubmit = async (e) => {
    e.preventDefault();
    const msg = document.getElementById('bookingMsg');
    if (!chosenBookingDate) {
        msg.style.color = 'red';
        msg.textContent = 'Please click an available green date on the calendar first.';
        return;
    }

    const res = await fetch('/api/appointments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            user_id: user.id,
            admin_id: document.getElementById('staffSelect').value,
            service_type: document.getElementById('serviceType').value,
            appointment_date: chosenBookingDate,
            start_time: document.getElementById('startTime').value,
            end_time: document.getElementById('endTime').value,
            booking_notes: document.getElementById('bookingNotes').value
        })
    });
    const data = await res.json();

    if (res.ok) {
        msg.style.color = 'green';
        msg.textContent = 'Appointment booked successfully!';
        setTimeout(() => { msg.textContent = ''; }, 4000); // Clears message after 4 seconds

        document.getElementById('bookingForm').reset();
        resetDateSelection();
        renderStudentCalendar();
        loadStudentRecords();
    }
    else {
        msg.style.color = 'red';
        msg.textContent = data.error;
    }
};

// Load & Save Student Emergency & Allergy Profile
// Load & Save Full Student Profile (Academic + Medical/Emergency)
// Load Notifications & Clinic Announcements
async function loadStudentNotifications() {
    try {
        const res = await fetch(`/api/student-notifications/${user.id}`);
        const data = await res.json();

        const unreadCount = (data.notifications || []).filter(n => !n.is_read).length;
        const badge = document.getElementById('notifUnreadBadge');
        if (badge) {
            if (unreadCount > 0) {
                badge.textContent = unreadCount;
                badge.classList.remove('hidden');
            } else {
                badge.classList.add('hidden');
            }
        }

        const notifBox = document.getElementById('studentNotifsList');
        if (notifBox) {
            notifBox.innerHTML = data.notifications?.length
                ? data.notifications.map(n => `
                    <div class="notif-item ${n.is_read ? '' : 'unread'}">
                        <div style="display:flex; justify-content:space-between; margin-bottom:4px;">
                            <strong style="color:#800000;">${n.title}</strong>
                            <small style="color:#777;">${new Date(n.created_at).toLocaleDateString()}</small>
                        </div>
                        <p style="font-size:0.88rem; color:#333; margin:0;">${n.message}</p>
                    </div>
                `).join('')
                : '<div class="empty-state">No notifications yet. Updates on your appointments and records will appear here.</div>';
        }

        const annBox = document.getElementById('clinicAnnouncementsList');
        if (annBox) {
            annBox.innerHTML = data.announcements?.length
                ? data.announcements.map(a => `
                    <div class="notif-item" style="border-left:4px solid #ffd700;">
                        <div style="display:flex; justify-content:space-between; margin-bottom:4px;">
                            <span class="status-pill status-Pending">${a.tag}</span>
                            <small style="color:#777;">${new Date(a.created_at).toLocaleDateString()}</small>
                        </div>
                        <strong style="display:block; color:#222; margin:4px 0;">${a.title}</strong>
                        <p style="font-size:0.88rem; color:#444; margin:0 0 6px 0;">${a.message}</p>
                        <small style="color:#777;">Posted by ${a.admin_role} ${a.admin_firstname} ${a.admin_lastname}</small>
                    </div>
                `).join('')
                : '<div class="empty-state">No clinic announcements posted at the moment.</div>';
        }
    } catch (err) {
        console.error('Notification load error:', err);
    }

    // Load Clinic Announcements directly so they always display on Overview & Bell screen
    async function loadClinicAnnouncements() {
        try {
            const res = await fetch('/api/announcements');
            const announcements = await res.json();
            const html = announcements.length
                ? announcements.map(a => `
                <div class="notif-item" style="border-left:4px solid #ffd700;">
                    <div style="display:flex; justify-content:space-between; margin-bottom:4px;">
                        <span class="status-pill status-Pending">${a.tag}</span>
                        <small style="color:#777;">${new Date(a.created_at).toLocaleDateString()}</small>
                    </div>
                    <strong style="display:block; color:#222; margin:4px 0;">${a.title}</strong>
                    <p style="font-size:0.88rem; color:#444; margin:0 0 6px 0;">${a.message}</p>
                    <small style="color:#777;">Posted by ${a.admin_role} ${a.admin_firstname} ${a.admin_lastname}</small>
                </div>
            `).join('')
                : '<div class="empty-state">No clinic announcements posted at the moment.</div>';

            const ovBox = document.getElementById('overviewAnnouncementsList');
            const modalBox = document.getElementById('clinicAnnouncementsList');
            if (ovBox) ovBox.innerHTML = html;
            if (modalBox) modalBox.innerHTML = html;
        } catch (err) {
            console.error('Announcements load error:', err);
        }
    }
    loadClinicAnnouncements();

}

const markReadBtn = document.getElementById('markAllReadBtn');
if (markReadBtn) {
    markReadBtn.onclick = async () => {
        await fetch(`/api/student-notifications/read/${user.id}`, { method: 'PUT' });
        loadStudentNotifications();
    };
}

// Load & Save Full Student Profile (Academic + Medical/Emergency)
async function loadStudentProfile() {
    const form = document.getElementById('studentProfileForm');
    if (!form) return;
    try {
        const res = await fetch(`/api/student-records/${user.id}`);
        const data = await res.json();
        if (data.profile) {
            if (document.getElementById('profPupId')) document.getElementById('profPupId').value = data.profile.pup_id_number || '';
            if (document.getElementById('profProgram')) document.getElementById('profProgram').value = data.profile.program || 'Unspecified';
            if (document.getElementById('profYearLevel')) document.getElementById('profYearLevel').value = data.profile.year_level || '1st Year';
            document.getElementById('profBloodType').value = data.profile.blood_type || '';
            document.getElementById('profAllergies').value = data.profile.allergies || '';
            document.getElementById('profEmergencyName').value = data.profile.emergency_contact_fullname || '';
            document.getElementById('profEmergencyPhone').value = data.profile.emergency_contact_number || '';
        }
    } catch (err) {
        console.error('Profile load error:', err);
    }

    form.onsubmit = async (e) => {
        e.preventDefault();
        const res = await fetch(`/api/student-profile/${user.id}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                program: document.getElementById('profProgram')?.value,
                year_level: document.getElementById('profYearLevel')?.value,
                blood_type: document.getElementById('profBloodType').value,
                allergies: document.getElementById('profAllergies').value,
                emergency_contact_fullname: document.getElementById('profEmergencyName').value,
                emergency_contact_number: document.getElementById('profEmergencyPhone').value
            })
        });
        const result = await res.json();
        alert(res.ok ? result.message : (result.error || 'Failed to update profile.'));
    };
}

loadStudentProfile();
loadStudentNotifications();
loadSchedules();
loadStudentRecords();


