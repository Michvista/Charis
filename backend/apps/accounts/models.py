from django.contrib.auth.models import AbstractUser
from django.db import models
from common.models import TimeStampedModel

class User(AbstractUser, TimeStampedModel):
    # Ensures email is unique 
    email = models.EmailField(unique=True)
    bio = models.TextField(blank=True, null=True)
    avatar_url = models.URLField(blank=True, null=True)

    # A throwaway account with a sample wardrobe; wiped after a day.
    is_demo = models.BooleanField(default=False, editable=False, db_index=True)
    # Paid try-on renders used, which are capped for demo accounts.
    tryon_renders = models.PositiveIntegerField(default=0, editable=False)

    # Use email for login instead of username
    USERNAME_FIELD = 'email'
    REQUIRED_FIELDS = ['username']

    def __str__(self):
        return self.email or self.username