const express = require('express');
const mysql = require('mysql2');
const bcrypt = require('bcryptjs');
const session = require('express-session');
const bodyParser = require('body-parser');
const path = require('path');

const app = express();
const PORT = 8000;

// Global database variable
let db = null;

// Middleware
app.use(bodyParser.urlencoded({ extended: true }));
app.use(bodyParser.json());
app.use(express.static(path.join(__dirname, 'public')));

// Session configuration
app.use(session({
    secret: 'student-management-secret-key',
    resave: false,
    saveUninitialized: false,
    cookie: { maxAge: 24 * 60 * 60 * 1000 }
}));

// MySQL Database Connection - Try multiple configurations
function connectToDatabase() {
    const dbConfig = {
        host: 'localhost',
        user: 'root',
        password: '',
        port: 3306
    };

    const testDb = mysql.createConnection(dbConfig);

    testDb.connect((err) => {
        if (err) {
            console.log('Port 3306 failed, trying 3307...');
            testDb.config.port = 3307;
            testDb.connect((err2) => {
                if (err2) {
                    console.log('Port 3307 failed, trying without port...');
                    testDb.config.port = undefined;
                    testDb.connect((err3) => {
                        if (err3) {
                            console.error(' MySQL Connection Failed!');
                            console.error('Error:', err3.message);
                            console.log('\n📋 Please check:');
                            console.log('1. Open XAMPP Control Panel');
                            console.log('2. Click "Start" next to MySQL');
                            console.log('3. Then restart this server');
                            return;
                        }
                        finishConnection(testDb);
                    });
                } else {
                    console.log('Connected on port 3307');
                    finishConnection(testDb);
                }
            });
        } else {
            console.log('Connected on port 3306');
            finishConnection(testDb);
        }
    });
}

function finishConnection(testDb) {
    // Create database
    testDb.query('CREATE DATABASE IF NOT EXISTS student_management', (err) => {
        if (err) {
            console.error('Error creating database:', err.message);
            return;
        }
        console.log(' Database created');
        
        // Switch to the database
        testDb.changeUser({ database: 'student_management' }, (err) => {
            if (err) {
                console.error('Error switching to database:', err.message);
                return;
            }
            console.log(' Connected to student_management');
            
            // Set global db
            db = testDb;
            
            // Create tables
            createTables();
        });
    });
}

function createTables() {
    const createUsersTable = `
        CREATE TABLE IF NOT EXISTS users (
            id INT AUTO_INCREMENT PRIMARY KEY,
            name VARCHAR(100) NOT NULL,
            username VARCHAR(50) UNIQUE NOT NULL,
            password VARCHAR(255) NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    `;
    
    const createStudentsTable = `
        CREATE TABLE IF NOT EXISTS students (
            id INT AUTO_INCREMENT PRIMARY KEY,
            user_id INT NOT NULL,
            name VARCHAR(100) NOT NULL,
            email VARCHAR(100) NOT NULL,
            phone VARCHAR(20),
            course VARCHAR(100),
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            UNIQUE KEY unique_user_email (user_id, email)
        )
    `;
    
    db.query(createUsersTable, (err) => {
        if (err) console.error('Error creating users table:', err.message);
        else console.log(' Users table ready');
    });
    
    db.query(createStudentsTable, (err) => {
        if (err) console.error('Error creating students table:', err.message);
        else console.log(' Students table ready');
    });
}

// Start connection
connectToDatabase();

// API Routes

// Register new user
app.post('/api/register', async (req, res) => {
    if (!db) return res.json({ success: false, message: 'Database not connected. Make sure MySQL is running!' });
    
    const { name, username, password } = req.body;
    
    if (!name || !username || !password) {
        return res.json({ success: false, message: 'Please fill all fields' });
    }
    
    // Validate name - only letters and spaces
    const nameRegex = /^[A-Za-z\s]+$/;
    if (!nameRegex.test(name)) {
        return res.json({ success: false, message: 'Name must contain only letters' });
    }
    
    if (name.trim().length < 2) {
        return res.json({ success: false, message: 'Name must be at least 2 characters' });
    }
    
    try {
        db.query('SELECT id FROM users WHERE username = ?', [username], async (err, results) => {
            if (err) return res.json({ success: false, message: 'Database error' });
            
            if (results.length > 0) {
                return res.json({ success: false, message: 'Username already exists' });
            }
            
            const hashedPassword = await bcrypt.hash(password, 10);
            
            db.query('INSERT INTO users (name, username, password) VALUES (?, ?, ?)', 
                [name.trim(), username, hashedPassword], 
                (err, result) => {
                    if (err) return res.json({ success: false, message: 'Error creating account' });
                    res.json({ success: true, message: 'Account created successfully!' });
                }
            );
        });
    } catch (error) {
        res.json({ success: false, message: 'Server error' });
    }
});

// Login user
app.post('/api/login', (req, res) => {
    if (!db) return res.json({ success: false, message: 'Database not connected. Make sure MySQL is running!' });
    
    const { username, password } = req.body;
    
    if (!username || !password) {
        return res.json({ success: false, message: 'Please enter username and password' });
    }
    
    db.query('SELECT * FROM users WHERE username = ?', [username], async (err, results) => {
        if (err) return res.json({ success: false, message: 'Database error' });
        
        if (results.length === 0) {
            return res.json({ success: false, message: 'Invalid username or password' });
        }
        
        const user = results[0];
        const isMatch = await bcrypt.compare(password, user.password);
        
        if (isMatch) {
            req.session.userId = user.id;
            req.session.username = user.username;
            res.json({ success: true, message: 'Login successful!' });
        } else {
            res.json({ success: false, message: 'Invalid username or password' });
        }
    });
});

// Check session
app.get('/api/check-session', (req, res) => {
    if (req.session.userId) {
        res.json({ loggedIn: true, username: req.session.username });
    } else {
        res.json({ loggedIn: false });
    }
});

// Logout
app.post('/api/logout', (req, res) => {
    req.session.destroy();
    res.json({ success: true });
});

// Forgot Password - Reset user password
app.post('/api/forgot-password', async (req, res) => {
    if (!db) return res.json({ success: false, message: 'Database not connected. Make sure MySQL is running!' });
    
    const { username, newPassword } = req.body;
    
    if (!username || !newPassword) {
        return res.json({ success: false, message: 'Please enter username and new password' });
    }
    
    if (newPassword.length < 6) {
        return res.json({ success: false, message: 'Password must be at least 6 characters' });
    }
    
    db.query('SELECT * FROM users WHERE username = ?', [username], async (err, results) => {
        if (err) return res.json({ success: false, message: 'Database error' });
        
        if (results.length === 0) {
            return res.json({ success: false, message: 'Username not found' });
        }
        
        const hashedPassword = await bcrypt.hash(newPassword, 10);
        
        db.query('UPDATE users SET password = ? WHERE username = ?', [hashedPassword, username], (err, result) => {
            if (err) return res.json({ success: false, message: 'Error updating password' });
            res.json({ success: true, message: 'Password reset successful! Redirecting to login...' });
        });
    });
});

// Student CRUD Operations

// Get all students
app.get('/api/students', (req, res) => {
    if (!db) return res.json({ success: false, message: 'Database not connected' });
    if (!req.session.userId) return res.json({ success: false, message: 'Unauthorized' });
    const userId = req.session.userId;
    db.query('SELECT * FROM students WHERE user_id = ? ORDER BY created_at ASC', [userId], (err, results) => {
        if (err) return res.json({ success: false, message: 'Error fetching students' });
        res.json({ success: true, students: results });
    });
});

// Add student
app.post('/api/students', (req, res) => {
    if (!db) return res.json({ success: false, message: 'Database not connected' });
    if (!req.session.userId) return res.json({ success: false, message: 'Unauthorized' });
    const { name, email, phone, course } = req.body;
    
    if (!name || !email) {
        return res.json({ success: false, message: 'Name and email are required' });
    }

    const trimmedName = name.trim();
    const trimmedEmail = email.trim();
    const trimmedPhone = phone ? phone.trim() : '';
    const trimmedCourse = course ? course.trim() : '';
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

    if (trimmedName.length === 0) {
        return res.json({ success: false, message: 'Student name cannot be empty' });
    }

    if (!emailRegex.test(trimmedEmail)) {
        return res.json({ success: false, message: 'Please enter a valid email address' });
    }

    const userId = req.session.userId;
    db.query('SELECT id FROM students WHERE user_id = ? AND email = ?', [userId, trimmedEmail], (err, existing) => {
        if (err) {
            console.error('Error checking existing students (add):', err.message);
            return res.json({ success: false, message: 'Database error checking student email. Please refresh and try again.' });
        }
        if (existing.length > 0) {
            return res.json({
                success: false,
                message: 'This email already exists in your account. Use a different email or edit the existing student.'
            });
        }

        const query = 'INSERT INTO students (user_id, name, email, phone, course) VALUES (?, ?, ?, ?, ?)';
        const values = [userId, trimmedName, trimmedEmail, trimmedPhone, trimmedCourse];

        db.query(query, values, (err, result) => {
            if (err) {
                console.error('Error adding student:', err.message);
                if (err.code === 'ER_DUP_ENTRY') {
                    return res.json({ success: false, message: 'This email already exists in your account.' });
                }
                return res.json({ success: false, message: 'Error adding student' });
            }
            res.json({ success: true, message: 'Student added successfully!', id: result.insertId });
        });
    });
});

// Update student
app.put('/api/students/:id', (req, res) => {
    if (!db) return res.json({ success: false, message: 'Database not connected' });
    if (!req.session.userId) return res.json({ success: false, message: 'Unauthorized' });
    
    const { name, email, phone, course } = req.body;
    const studentId = req.params.id;
    const userId = req.session.userId;

    if (!name || !email) {
        return res.json({ success: false, message: 'Name and email are required' });
    }

    const trimmedName = name.trim();
    const trimmedEmail = email.trim();
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

    if (trimmedName.length === 0) {
        return res.json({ success: false, message: 'Student name cannot be empty' });
    }

    if (!emailRegex.test(trimmedEmail)) {
        return res.json({ success: false, message: 'Please enter a valid email address' });
    }

    const trimmedPhone = phone ? phone.trim() : '';
    const trimmedCourse = course ? course.trim() : '';

    // Check for duplicate email in the same account (exclude current student)
    db.query('SELECT id FROM students WHERE user_id = ? AND email = ? AND id != ?', [userId, trimmedEmail, studentId], (err, existing) => {
        if (err) {
            console.error('Error checking existing students (update):', err.message);
            return res.json({ success: false, message: 'Database error checking student email. Please refresh and try again.' });
        }
        if (existing.length > 0) {
            return res.json({
                success: false,
                message: 'This email already exists in your account for another student. Use a different email or update that student instead.'
            });
        }

        db.query('UPDATE students SET name = ?, email = ?, phone = ?, course = ? WHERE id = ? AND user_id = ?',
            [trimmedName, trimmedEmail, trimmedPhone, trimmedCourse, studentId, userId],
            (err, result) => {
                if (err) {
                    console.error('Error updating student:', err.message);
                    if (err.code === 'ER_DUP_ENTRY') {
                        return res.json({ success: false, message: 'This email already exists in your account.' });
                    }
                    return res.json({ success: false, message: 'Error updating student' });
                }
                if (result.affectedRows === 0) return res.json({ success: false, message: 'Student not found or not authorized' });
                res.json({ success: true, message: 'Student updated successfully!' });
            }
        );
    });
});

// Delete student
app.delete('/api/students/:id', (req, res) => {
    if (!db) return res.json({ success: false, message: 'Database not connected' });
    if (!req.session.userId) return res.json({ success: false, message: 'Unauthorized' });
    
    const studentId = req.params.id;
    const userId = req.session.userId;
    
    db.query('DELETE FROM students WHERE id = ? AND user_id = ?', [studentId, userId], (err, result) => {
        if (err) return res.json({ success: false, message: 'Error deleting student' });
        if (result.affectedRows === 0) return res.json({ success: false, message: 'Student not found or not authorized' });
        res.json({ success: true, message: 'Student deleted successfully!' });
    });
});

// Serve HTML pages
app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.get('/register', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'register.html'));
});

app.get('/dashboard', (req, res) => {
    if (!req.session.userId) {
        return res.redirect('/');
    }
    res.sendFile(path.join(__dirname, 'public', 'dashboard.html'));
});

// Start server
app.listen(PORT, () => {
    console.log(`Server running at http://localhost:${PORT}`);
});
