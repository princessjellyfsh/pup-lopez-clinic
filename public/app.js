const roleSelector = document.getElementById('roleSelector');
const loginForm = document.getElementById('loginForm');
const registerForm = document.getElementById('registerForm');
const promptText = document.getElementById('promptText');
const registerPrompt = document.getElementById('registerPrompt');
const messageBox = document.getElementById('messageBox');
const greetingTitle = document.getElementById('greetingTitle');

let selectedDestination = 'Student'; // Tracks which button the user clicked

// Click "Student" button
document.getElementById('btnStudentRole').onclick = () => {
    selectedDestination = 'Student';
    roleSelector.classList.add('hidden');
    loginForm.classList.remove('hidden');
    registerPrompt.classList.remove('hidden');
    greetingTitle.textContent = 'Hi, PUPian!';
    promptText.textContent = 'Student Portal Login';
    messageBox.textContent = '';
};

// Click "Clinic Staff" button
document.getElementById('btnStaffRole').onclick = () => {
    selectedDestination = 'Staff';
    roleSelector.classList.add('hidden');
    loginForm.classList.remove('hidden');
    registerPrompt.classList.add('hidden');
    greetingTitle.textContent = 'Clinic Staff Login'; // Updates header for Nurse/Dentist!
    promptText.textContent = 'Sign in to start your session';
    messageBox.textContent = '';
};

// Back to Role Buttons
document.getElementById('linkBackToRoles').onclick = (e) => {
    e.preventDefault();
    loginForm.classList.add('hidden');
    registerForm.classList.add('hidden');
    roleSelector.classList.remove('hidden');
    greetingTitle.textContent = 'Hi, PUPian!';
    promptText.textContent = '↓ Please click or tap your destination.';
    messageBox.textContent = '';
};

// Switch to Student Registration
document.getElementById('linkToRegister').onclick = (e) => {
    e.preventDefault();
    loginForm.classList.add('hidden');
    registerForm.classList.remove('hidden');
    promptText.textContent = 'Create Your Student Clinic Account';
    messageBox.textContent = '';
};

// Switch back to Login from Registration
document.getElementById('linkBackToLogin').onclick = (e) => {
    e.preventDefault();
    registerForm.classList.add('hidden');
    loginForm.classList.remove('hidden');
    promptText.textContent = 'Student Portal Login';
    messageBox.textContent = '';
};

// Handle Student Registration
registerForm.onsubmit = async (e) => {
    e.preventDefault();
        const payload = {
        pup_id_number: document.getElementById('pupId').value,
        user_firstname: document.getElementById('firstName').value,
        user_midname: document.getElementById('midName').value,
        user_lastname: document.getElementById('lastName').value,
        program: document.getElementById('program').value,
        year_level: document.getElementById('yearLevel').value,
        blood_type: document.getElementById('bloodType').value,
        user_email: document.getElementById('regEmail').value,
        password: document.getElementById('regPassword').value,
        allergies: document.getElementById('allergies').value,
        emergency_contact_fullname: document.getElementById('emergencyName').value,
        emergency_contact_number: document.getElementById('emergencyPhone').value
    };


    const res = await fetch('/api/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
    });
    const data = await res.json();

    if (res.ok) {
        messageBox.style.color = 'green';
        messageBox.textContent = 'Account created! Please log in.';
        registerForm.reset();
        registerForm.classList.add('hidden');
        loginForm.classList.remove('hidden');
    } else {
        messageBox.style.color = 'red';
        messageBox.textContent = data.error;
    }
};

// Handle Login
loginForm.onsubmit = async (e) => {
    e.preventDefault();
    const res = await fetch('/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            email: document.getElementById('loginEmail').value,
            password: document.getElementById('loginPassword').value
        })
    });
    const data = await res.json();

    if (res.ok) {
        if (selectedDestination === 'Student' && data.role !== 'Student') {
            messageBox.style.color = 'red';
            messageBox.textContent = 'Please use the Clinic Staff button to log in.';
            return;
        }
        if (selectedDestination === 'Staff' && data.role === 'Student') {
            messageBox.style.color = 'red';
            messageBox.textContent = 'Please use the Student button to log in.';
            return;
        }

        localStorage.setItem('clinicUser', JSON.stringify(data));
        messageBox.style.color = 'green';
        messageBox.textContent = `Welcome, ${data.name} (${data.role})!`;

        if (data.role === 'Student') {
            window.location.href = 'student.html';
        } else {
            window.location.href = 'admin.html';
        }
    } else {
        messageBox.style.color = 'red';
        messageBox.textContent = data.error;
    }
    
};
