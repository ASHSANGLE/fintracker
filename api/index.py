import sys
import os

# Add the project root to sys.path so imports work
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app import app

# Vercel expects a WSGI-compatible variable named 'app'
# (already named 'app' in the Flask app, just re-export)
